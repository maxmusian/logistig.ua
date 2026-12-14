import {
  SCHEMA_VERSION,
  STORE_KEYS,
  StorageQuotaError,
  get as storeGet,
  getRecoveryNotice,
  initializeStore,
  remove as storeRemove,
  set as storeSet,
} from "../js/core/store.js";
import { getMaintenanceStatus } from "../js/core/utils.js";
import * as audit from "../js/data/audit.js";
import * as clients from "../js/data/clients.js";
import * as drivers from "../js/data/drivers.js";
import * as locations from "../js/data/locations.js";
import * as orders from "../js/data/orders.js";
import { calculatePrice } from "../js/data/pricing.js";
import {
  aggregateTimeSeries,
  buildReport,
  calculateDashboardKpis,
  getTopClients,
  getVehicleFuelData,
  getVehicleLoadData,
} from "../js/data/analytics.js";
import * as tariffs from "../js/data/tariffs.js";
import * as trackingEvents from "../js/data/tracking-events.js";
import * as trips from "../js/data/trips.js";
import { getEstimatedArrival, getTripPosition, getTripProgress } from "../js/data/trip-progress.js";
import * as vehicles from "../js/data/vehicles.js";
import { ValidationError } from "../js/data/entity-service.js";
import {
  AuthError,
  createAccount,
  deleteAccount,
  getSession,
  getRole,
  login,
  requireRole,
  resetAccountPassword,
  ROLES,
  SESSION_TIMEOUT_MS,
  setAccountEnabled,
} from "../js/core/auth.js";

const resultsBody = document.querySelector("#test-results");
const summary = document.querySelector("#test-summary");
const results = [];
let sampleSequence = 0;
const originalData = localStorage.getItem(STORE_KEYS.data);
const originalVersion = localStorage.getItem(STORE_KEYS.version);

function assert(condition, message = "Умова перевірки не виконана.") {
  if (!condition) {
    throw new Error(message);
  }
}

function expectValidation(action) {
  try {
    action();
  } catch (error) {
    assert(error instanceof ValidationError, `Очікувалася ValidationError, отримано ${error.name}.`);
    return;
  }
  throw new Error("Очікувана помилка валідації не виникла.");
}

function sampleClient() {
  sampleSequence += 1;
  return {
    name: `Тестовий клієнт ${sampleSequence}`,
    contactPerson: "Тест Контакт",
    phone: `+380${String(900000000 + sampleSequence).slice(-9)}`,
    email: `test-${Date.now()}-${sampleSequence}@example.ua`,
    address: "Україна, тестова адреса",
    type: "company",
  };
}

function sampleOrder(overrides = {}) {
  const [origin, destination] = locations.list();
  const distanceKm = Number(locations.distanceBetween(origin.id, destination.id).toFixed(2));
  const cargoType = "standard";
  const weightTons = 2;
  const tariff = tariffs.list().find((item) => item.cargoType === cargoType);
  const cost = calculatePrice({ distanceKm, weightTons, cargoType }, tariff).total;
  return {
    clientId: clients.list()[0].id,
    cargo: "Тестовий вантаж",
    cargoType,
    originId: origin.id,
    destinationId: destination.id,
    loadingDate: "2031-02-04",
    weightTons,
    volumeM3: 10,
    packageCount: 2,
    specialConditions: "",
    distanceKm,
    cost,
    status: "Нова",
    createdAt: "2031-02-03T08:00:00.000Z",
    ...overrides,
  };
}

function removeOrder(order) {
  trackingEvents.list()
    .filter((event) => event.orderId === order.id)
    .forEach((event) => trackingEvents.remove(event.id));
  orders.remove(order.id);
}

function sampleTrip(overrides = {}) {
  const order = orders.create(sampleOrder());
  orders.transitionStatus(order.id, "Підтверджена");
  const vehicle = vehicles.list().find((item) => item.condition === "available"
    && item.capacityTons >= order.weightTons
    && item.volumeM3 >= order.volumeM3);
  const driver = drivers.list().find((item) => item.status === "available");
  return {
    order,
    input: {
      vehicleId: vehicle.id,
      driverId: driver.id,
      orderIds: [order.id],
      stops: [order.originId, order.destinationId],
      startAt: "2031-02-04T08:00:00.000Z",
      ...overrides,
    },
  };
}

function removeSampleTrip(sample, trip) {
  if (trip) {
    trackingEvents.list()
      .filter((event) => event.tripId === trip.id)
      .forEach((event) => trackingEvents.remove(event.id));
    trips.remove(trip.id);
  }
  removeOrder(sample.order);
}

function finishTrip(trip) {
  let current = trips.get(trip.id);
  while (current.completedStops.length < current.stops.length) {
    current = trips.advanceStop(current.id);
  }
  return trips.transitionStatus(current.id, trips.TRIP_STATUSES.completed);
}

function randomTestPassword() {
  return [...crypto.getRandomValues(new Uint8Array(24))]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
}

async function run(name, check) {
  try {
    await check();
    results.push({ name, passed: true, details: "Перевірку пройдено." });
  } catch (error) {
    results.push({
      name,
      passed: false,
      details: error instanceof Error ? error.message : String(error),
    });
  }
}

function addResultRow(result, index) {
  const row = document.createElement("tr");
  const number = document.createElement("td");
  number.textContent = String(index + 1);
  const name = document.createElement("td");
  name.textContent = result.name;
  const status = document.createElement("td");
  status.className = result.passed ? "result-pass" : "result-fail";
  status.textContent = result.passed ? "PASS" : "FAIL";
  const details = document.createElement("td");
  details.textContent = result.details;
  row.append(number, name, status, details);
  resultsBody.append(row);
}

if (getRole() !== ROLES.admin) {
 summary.textContent = "Для запуску тестів увійдіть як адміністратор у застосунку, а потім знову відкрийте цю сторінку.";
} else {
await run("Мутації вимагають роль адміністратора", () => {
  assert(requireRole([ROLES.admin]).role === ROLES.admin);
  try {
    requireRole([ROLES.driver]);
  } catch (error) {
    assert(error instanceof AuthError);
    return;
  }
  throw new Error("Перевірка ролі пропустила недозволену дію.");
});
await run("Сесія завершується після 30 хвилин бездіяльності", () => {
  const previousSession = sessionStorage.getItem("logistig.auth.session");
  const expiredSession = JSON.parse(previousSession);
  expiredSession.lastActivity = Date.now() - SESSION_TIMEOUT_MS - 1;
  try {
    sessionStorage.setItem("logistig.auth.session", JSON.stringify(expiredSession));
    assert(getSession() === null, "Прострочену сесію не завершено.");
  } finally {
    sessionStorage.setItem("logistig.auth.session", previousSession);
  }
  assert(getRole() === ROLES.admin, "Сесію адміністратора не відновлено після тесту.");
});
await run("Облікові записи використовують PBKDF2 і перевіряють сесію", async () => {
  const username = `test-${crypto.randomUUID().slice(0, 8)}`;
  const password = randomTestPassword();
  const replacementPassword = randomTestPassword();
  const previousSession = sessionStorage.getItem("logistig.auth.session");
  const previousAttempts = localStorage.getItem("logistig.auth.login-attempts");
  let account = null;
  try {
    account = await createAccount({ username, role: ROLES.dispatcher, password });
    const stored = storeGet("users").find((item) => item.id === account.id);
    assert(stored.passwordIterations >= 100_000);
    assert(stored.passwordHash !== password && !Object.hasOwn(stored, "password"));
    assert(/^[a-f0-9]{32}$/i.test(stored.passwordSalt));
    assert(!Object.hasOwn(account, "passwordHash"));

    const authenticated = await login(username, password);
    assert(authenticated.role === ROLES.dispatcher);
    const dispatcherSession = sessionStorage.getItem("logistig.auth.session");
    if (previousSession === null) sessionStorage.removeItem("logistig.auth.session");
    else sessionStorage.setItem("logistig.auth.session", previousSession);
    await resetAccountPassword(account.id, replacementPassword);
    const replaced = storeGet("users").find((item) => item.id === account.id);
    assert(replaced.passwordSalt !== stored.passwordSalt);
    sessionStorage.setItem("logistig.auth.session", dispatcherSession);
    assert(getSession() === null, "Скидання пароля не завершило попередню сесію.");
    if (previousSession === null) sessionStorage.removeItem("logistig.auth.session");
    else sessionStorage.setItem("logistig.auth.session", previousSession);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        await login(username, randomTestPassword());
      } catch (error) {
        assert(error instanceof AuthError);
        if (attempt === 4) assert(error.message.includes("заблоковано"));
      }
    }
    try {
      await login(username, replacementPassword);
      throw new Error("П'ятий невдалий вхід не заблокував доступ.");
    } catch (error) {
      assert(error instanceof AuthError && error.message.includes("заблоковано"));
    }
  } finally {
    if (previousSession === null) sessionStorage.removeItem("logistig.auth.session");
    else sessionStorage.setItem("logistig.auth.session", previousSession);
    if (previousAttempts === null) localStorage.removeItem("logistig.auth.login-attempts");
    else localStorage.setItem("logistig.auth.login-attempts", previousAttempts);
    if (account) deleteAccount(account.id);
  }
});
await run("Обліковий запис водія має унікальний зв'язок із довідником", async () => {
  const driverRecord = drivers.list().find((item) => !storeGet("users").some((user) => user.driverId === item.id));
  assert(Boolean(driverRecord), "Немає вільного запису водія для тесту.");
  const account = await createAccount({
    username: `driver-${crypto.randomUUID().slice(0, 8)}`,
    role: ROLES.driver,
    driverId: driverRecord.id,
    password: randomTestPassword(),
  });
  try {
    try {
      await createAccount({
        username: `driver-${crypto.randomUUID().slice(0, 8)}`,
        role: ROLES.driver,
        driverId: driverRecord.id,
        password: randomTestPassword(),
      });
    } catch (error) {
      assert(error instanceof AuthError);
      return;
    }
    throw new Error("Довідникового водія можна було прив'язати двічі.");
  } finally {
    deleteAccount(account.id);
  }
});
await run("Водій може пройти власні зупинки й підтвердити доставку", async () => {
  const sample = sampleTrip({ startAt: new Date(Date.now() - 60_000).toISOString() });
  const username = `driver-${crypto.randomUUID().slice(0, 8)}`;
  const password = randomTestPassword();
  const previousSession = sessionStorage.getItem("logistig.auth.session");
  let account;
  let trip;
  try {
    account = await createAccount({
      username,
      role: ROLES.driver,
      driverId: sample.input.driverId,
      password,
    });
    trip = trips.create(sample.input);
    trips.transitionStatus(trip.id, trips.TRIP_STATUSES.inTransit);
    await login(username, password);
    trips.advanceStop(trip.id);
    expectValidation(() => trips.transitionStatus(trip.id, trips.TRIP_STATUSES.completed));
    trips.advanceStop(trip.id);
    assert(orders.get(sample.order.id).status === "Доставлена");
    trips.transitionStatus(trip.id, trips.TRIP_STATUSES.completed);
    assert(trips.get(trip.id).status === trips.TRIP_STATUSES.completed);
  } finally {
    if (previousSession === null) sessionStorage.removeItem("logistig.auth.session");
    else sessionStorage.setItem("logistig.auth.session", previousSession);
    removeSampleTrip(sample, trip);
    if (account) deleteAccount(account.id);
  }
});
await run("Початковий набір містить 12 клієнтів", () => {
  assert(clients.list().length === 12);
});
await run("Seed містить 10 транспортних засобів із місткістю", () => {
  assert(vehicles.list().length === 10);
  assert(vehicles.list().every((vehicle) => (
    vehicle.capacityTons > 0
    && vehicle.volumeM3 > 0
    && vehicle.fuelConsumptionLPer100Km >= 0
    && Boolean(vehicle.make)
  )));
});
await run("Seed містить 10 водіїв із категоріями посвідчень", () => {
  assert(drivers.list().length === 10);
  assert(drivers.list().every((driver) => driver.licenseCategories.length > 0));
});
await run("Seed містить 15 пунктів із координатами", () => {
  assert(locations.list().length === 15);
  assert(locations.list().every((location) => Number.isFinite(location.latitude) && Number.isFinite(location.longitude)));
});
await run("Seed містить 4 типи тарифів", () => {
  assert(tariffs.list().length === 4);
  assert(tariffs.list().every((tariff) => (
    tariff.pricePerKm >= 0
    && tariff.pricePerTon >= 0
    && tariff.surchargeMultiplier >= 1
    && tariff.minimumCost >= 0
  )));
});
await run("Seed містить 30 заявок у різних статусах", () => {
  assert(orders.list().length === 30);
  assert(new Set(orders.list().map((order) => order.status)).size === 6);
});
await run("Seed містить 15 рейсів", () => assert(trips.list().length === 15));
await run("Seed містить активний рейс зі зв'язаною заявкою", () => {
  const activeTrip = trips.list().find((trip) => trip.status === trips.TRIP_STATUSES.inTransit);
  assert(Boolean(activeTrip));
  assert(activeTrip.orderIds.every((id) => orders.get(id).status === "У дорозі"));
});
await run("Положення активного рейсу й орієнтовне прибуття обчислюються", () => {
  const activeTrip = trips.list().find((trip) => trip.status === trips.TRIP_STATUSES.inTransit);
  const position = getTripPosition(activeTrip, locations.list());
  assert(position && Number.isFinite(position.latitude) && Number.isFinite(position.longitude));
  assert(getTripProgress(activeTrip) >= 0 && getTripProgress(activeTrip) <= 100);
  assert(getEstimatedArrival(activeTrip) instanceof Date);
});
await run("Номери заявок і рейсів у seed унікальні між собою", () => {
  const numbers = [...orders.list(), ...trips.list()].map((record) => record.number);
  assert(new Set(numbers).size === numbers.length, "У seed знайдено повторний номер документа.");
});
await run("Seed містить події відстеження й журнал аудиту", () => {
  assert(trackingEvents.list().length >= 15);
  assert(Array.isArray(audit.list()));
});
await run("get знаходить клієнта за ID, list повертає копію", () => {
  const client = clients.list()[0];
  const copy = clients.get(client.id);
  copy.name = "Змінено лише копію";
  assert(clients.get(client.id).name === client.name);
});
await run("create додає клієнта з унікальним ID", () => {
  const client = clients.create(sampleClient());
  try {
    assert(Boolean(client.id) && clients.get(client.id).email === client.email);
  } finally {
    clients.remove(client.id);
  }
});
await run("update змінює дані клієнта", () => {
  const client = clients.create(sampleClient());
  try {
    const updated = clients.update(client.id, { name: "Оновлена тестова назва" });
    assert(updated.name === "Оновлена тестова назва");
  } finally {
    clients.remove(client.id);
  }
});
await run("remove видаляє непов'язаний запис", () => {
  const client = clients.create(sampleClient());
  assert(clients.remove(client.id).id === client.id);
  assert(clients.get(client.id) === null);
});
await run("Валідація відхиляє дубльований email клієнта", () => {
  expectValidation(() => clients.create({ ...sampleClient(), email: clients.list()[0].email }));
});
await run("Валідація відхиляє порожні обов'язкові поля", () => {
  expectValidation(() => clients.create({ ...sampleClient(), name: "" }));
});
await run("Тип клієнта обмежений довідником", () => {
  expectValidation(() => clients.create({ ...sampleClient(), type: "unknown" }));
});
await run("Валідація відхиляє дубльований номерний знак", () => {
  expectValidation(() => vehicles.create({
    plate: vehicles.list()[0].plate,
    make: "Тестова марка",
    type: "van",
    capacityTons: 1,
    volumeM3: 5,
    fuelConsumptionLPer100Km: 10,
    condition: "available",
    nextMaintenance: "2031-03-01",
  }));
});
await run("Валідація вимагає марку й витрату пального", () => {
  expectValidation(() => vehicles.create({
    plate: "AA9999ZZ",
    type: "van",
    capacityTons: 1,
    volumeM3: 5,
    condition: "available",
    nextMaintenance: "2031-03-01",
  }));
});
await run("Валідація контролює діапазон вантажопідйомності", () => {
  expectValidation(() => vehicles.update(vehicles.list()[0].id, { capacityTons: -1 }));
});
await run("Валідація перевіряє середню витрату пального", () => {
  expectValidation(() => vehicles.update(vehicles.list()[0].id, { fuelConsumptionLPer100Km: 101 }));
});
await run("Валідація контролює унікальність посвідчення водія", () => {
  expectValidation(() => drivers.create({
    name: "Тестовий водій",
    licenseNumber: drivers.list()[0].licenseNumber,
    licenseCategories: ["C"],
    status: "available",
    phone: "+380999999998",
  }));
});
await run("Водій може мати кілька унікальних категорій прав", () => {
  const driver = drivers.create({
    name: "Новий Тестовий Водій",
    licenseNumber: "UA-999998",
    licenseCategories: ["C", "CE"],
    status: "available",
    phone: "+380999999997",
  });
  try {
    assert(driver.licenseCategories.length === 2);
  } finally {
    drivers.remove(driver.id);
  }
});
await run("Валідація відхиляє повтор категорії прав", () => {
  expectValidation(() => drivers.update(drivers.list()[0].id, { licenseCategories: ["C", "C"] }));
});
await run("Видалення водія, призначеного на рейс, заборонено", () => {
  expectValidation(() => drivers.remove(drivers.list()[0].id));
});
await run("Видалення транспорту, призначеного на рейс, заборонено", () => {
  expectValidation(() => vehicles.remove(vehicles.list()[0].id));
});
await run("Валідація обмежує координати пункту", () => {
  expectValidation(() => locations.create({
    name: "Тестовий склад",
    city: "Київ",
    type: "warehouse",
    address: "Тест",
    latitude: 91,
    longitude: 30,
  }));
});
await run("Видалення пункту, використаного в заявці, заборонено", () => {
  expectValidation(() => locations.remove(locations.list()[0].id));
});
await run("Індикатор ТО спрацьовує до 14 днів", () => {
  const today = new Date("2031-01-01T12:00:00.000Z");
  assert(getMaintenanceStatus("2031-01-14", today) === "soon");
  assert(getMaintenanceStatus("2031-01-15", today) === "scheduled");
  assert(getMaintenanceStatus("2030-12-31", today) === "overdue");
});
await run("Відстань між пунктами обчислюється формулою Гаверсина", () => {
  const [kyiv, lviv] = locations.list();
  const distance = locations.distanceBetween(kyiv.id, lviv.id);
  assert(distance > 400 && distance < 550, `Неочікувана відстань: ${distance}`);
});
await run("Розрахунок тарифу враховує відстань і вагу", () => {
  const result = calculatePrice({
    distanceKm: 100,
    weightTons: 2,
    cargoType: "standard",
  }, {
    cargoType: "standard",
    pricePerKm: 28,
    pricePerTon: 110,
    surchargeMultiplier: 1,
    minimumCost: 500,
  });
  assert(result.distanceCharge === 2800 && result.weightCharge === 220);
  assert(result.cargoSurcharge === 0 && result.total === 3020);
});
await run("Розрахунок додає надбавку за тип вантажу", () => {
  const result = calculatePrice({
    distanceKm: 100,
    weightTons: 2,
    cargoType: "hazardous",
  }, {
    cargoType: "hazardous",
    pricePerKm: 42,
    pricePerTon: 160,
    surchargeMultiplier: 1.5,
    minimumCost: 900,
  });
  assert(result.subtotal === 6780 && result.cargoSurcharge === 2260);
});
await run("Мінімальна вартість застосовується до малого замовлення", () => {
  const result = calculatePrice({
    distanceKm: 1,
    weightTons: 0.1,
    cargoType: "standard",
  }, {
    cargoType: "standard",
    pricePerKm: 1,
    pricePerTon: 1,
    surchargeMultiplier: 1,
    minimumCost: 500,
  });
  assert(result.subtotal === 1.1 && result.minimumAdjustment === 498.9 && result.total === 500);
});
await run("Розрахунок відхиляє некоректні вхідні дані", () => {
  try {
    calculatePrice({ distanceKm: -1, weightTons: 1, cargoType: "standard" }, tariffs.list()[0]);
  } catch (error) {
    assert(error instanceof RangeError, `Очікувалася RangeError, отримано ${error.name}.`);
    return;
  }
  throw new Error("Некоректна відстань не була відхилена.");
});
await run("Сервіс заявки перевіряє маршрутну відстань", () => {
  expectValidation(() => orders.create(sampleOrder({ distanceKm: 1 })));
});
await run("Сервіс заявки відхиляє ручну вартість, що не відповідає тарифу", () => {
  const validOrder = sampleOrder();
  expectValidation(() => orders.create({ ...validOrder, cost: validOrder.cost + 1 }));
});
await run("create генерує унікальний номер заявки потрібного формату", () => {
  const first = orders.create(sampleOrder());
  const second = orders.create(sampleOrder());
  try {
    assert(/^ЗЯВ-\d{8}-\d{4}$/.test(first.number));
    assert(first.number !== second.number);
  } finally {
    removeOrder(first);
    removeOrder(second);
  }
});
await run("Валідація відхиляє дубльований номер заявки", () => {
  expectValidation(() => orders.create(sampleOrder({ number: orders.list()[0].number })));
});
await run("Валідація відхиляє вагу поза допустимим діапазоном", () => {
  expectValidation(() => orders.create(sampleOrder({ weightTons: 0 })));
});
await run("Кількість місць має бути цілим числом", () => {
  expectValidation(() => orders.create(sampleOrder({ packageCount: 1.5 })));
});
await run("Дата завантаження має бути коректною календарною датою", () => {
  expectValidation(() => orders.create(sampleOrder({ loadingDate: "2031-02-30" })));
});
await run("Нова заявка отримує початкову подію відстеження", () => {
  const order = orders.create(sampleOrder());
  try {
    const event = trackingEvents.list().find((item) => item.orderId === order.id);
    assert(event?.status === "Нова" && event.occurredAt === order.createdAt);
  } finally {
    removeOrder(order);
  }
});
await run("Дозволений перехід статусу аудіюється й додається до відстеження", () => {
  const order = orders.create(sampleOrder());
  try {
    const updated = orders.transitionStatus(order.id, "Підтверджена");
    const event = trackingEvents.list()
      .filter((item) => item.orderId === order.id)
      .find((item) => item.status === "Підтверджена");
    assert(updated.status === "Підтверджена");
    assert(Boolean(event?.occurredAt));
    assert(audit.list().some((item) => item.entityId === order.id && item.action === "update"));
  } finally {
    removeOrder(order);
  }
});
await run("Зафіксовану вартість і маршрут заявки не можна редагувати", () => {
  const order = orders.create(sampleOrder());
  try {
    expectValidation(() => orders.update(order.id, { cost: order.cost + 1 }));
    expectValidation(() => orders.update(order.id, { originId: locations.list()[2].id }));
  } finally {
    removeOrder(order);
  }
});
await run("Недопустимий перехід статусу заборонено", () => {
  const order = orders.create(sampleOrder());
  try {
    expectValidation(() => orders.transitionStatus(order.id, "У дорозі"));
    expectValidation(() => orders.update(order.id, { status: "У дорозі" }));
    assert(orders.get(order.id).status === "Нова");
  } finally {
    removeOrder(order);
  }
});
await run("Скасування після переходу «У дорозі» заборонено", () => {
  const order = orders.create(sampleOrder());
  try {
    orders.transitionStatus(order.id, "Підтверджена");
    orders.transitionStatus(order.id, "Призначена на рейс");
    orders.transitionStatus(order.id, "У дорозі");
    expectValidation(() => orders.transitionStatus(order.id, "Скасована"));
  } finally {
    removeOrder(order);
  }
});
await run("Заявку можна скасувати до відправлення в дорогу", () => {
  const order = orders.create(sampleOrder());
  try {
    const cancelled = orders.transitionStatus(order.id, "Скасована");
    assert(cancelled.status === "Скасована");
    expectValidation(() => orders.transitionStatus(order.id, "Підтверджена"));
  } finally {
    removeOrder(order);
  }
});
await run("Доставлену заявку не можна повернути до попереднього статусу", () => {
  const order = orders.create(sampleOrder());
  try {
    orders.transitionStatus(order.id, "Підтверджена");
    orders.transitionStatus(order.id, "Призначена на рейс");
    orders.transitionStatus(order.id, "У дорозі");
    const delivered = orders.transitionStatus(order.id, "Доставлена");
    assert(delivered.status === "Доставлена");
    assert(orders.getAllowedNextStatuses(delivered.status).length === 0);
    expectValidation(() => orders.transitionStatus(order.id, "Підтверджена"));
  } finally {
    removeOrder(order);
  }
});
await run("Не дозволено видаляти клієнта, пов'язаного із заявками", () => {
  expectValidation(() => clients.remove(clients.list()[0].id));
});
await run("create генерує унікальні номери рейсів", () => {
  const firstSample = sampleTrip();
  const secondSample = sampleTrip();
  secondSample.input.vehicleId = vehicles.list().find((vehicle) => (
    vehicle.condition === "available" && vehicle.id !== firstSample.input.vehicleId
      && vehicle.capacityTons >= secondSample.order.weightTons
      && vehicle.volumeM3 >= secondSample.order.volumeM3
  )).id;
  secondSample.input.driverId = drivers.list().find((driver) => driver.id !== firstSample.input.driverId).id;
  secondSample.input.startAt = "2031-02-05T08:00:00.000Z";
  let first;
  let second;
  try {
    first = trips.create(firstSample.input);
    second = trips.create(secondSample.input);
    assert(/^ЗЯВ-\d{8}-\d{4}$/.test(first.number));
    assert(first.number !== second.number);
  } finally {
    removeSampleTrip(firstSample, first);
    removeSampleTrip(secondSample, second);
  }
});
await run("Номер рейсу не дублює номер заявки", () => {
  const sample = sampleTrip();
  let trip;
  try {
    trip = trips.create({ ...sample.input, createdAt: sample.order.createdAt });
    assert(sample.order.number !== trip.number, "Заявка й рейс отримали однаковий номер.");
  } finally {
    removeSampleTrip(sample, trip);
  }
});
await run("Валідація відхиляє дубльований номер рейсу", () => {
  const sample = sampleTrip({ number: trips.list()[0].number });
  try {
    expectValidation(() => trips.create(sample.input));
  } finally {
    removeSampleTrip(sample, null);
  }
});
await run("Валідація відхиляє рейс із некоректним часом", () => {
  const sample = sampleTrip({ startAt: "invalid-date" });
  try {
    expectValidation(() => trips.create(sample.input));
  } finally {
    removeSampleTrip(sample, null);
  }
});
await run("Перевантаження за вагою забороняє призначення", () => {
  const sample = sampleTrip({ vehicleId: vehicles.list()[0].id });
  try {
    const preview = trips.previewTrip(sample.input);
    assert(preview.errors.some((message) => message.includes("перевищує вантажопідйомність")));
    expectValidation(() => trips.create(sample.input));
  } finally {
    removeSampleTrip(sample, null);
  }
});
await run("Перевантаження за об'ємом забороняє призначення", () => {
  const sample = sampleTrip();
  try {
    orders.update(sample.order.id, { volumeM3: 33 });
    const preview = trips.previewTrip(sample.input);
    assert(preview.errors.some((message) => message.includes("перевищує об'єм кузова")));
  } finally {
    removeSampleTrip(sample, null);
  }
});
await run("Автомобіль на ТО не можна призначити", () => {
  const maintenanceVehicle = vehicles.list().find((vehicle) => vehicle.condition === "maintenance");
  const sample = sampleTrip({ vehicleId: maintenanceVehicle.id });
  try {
    const preview = trips.previewTrip(sample.input);
    assert(preview.errors.some((message) => message.includes("технічному обслуговуванні")));
  } finally {
    removeSampleTrip(sample, null);
  }
});
await run("Конфлікт часу для авто й водія блокує створення рейсу", () => {
  const firstSample = sampleTrip();
  const secondSample = sampleTrip();
  let trip;
  try {
    trip = trips.create(firstSample.input);
    secondSample.input.vehicleId = firstSample.input.vehicleId;
    secondSample.input.driverId = firstSample.input.driverId;
    secondSample.input.startAt = firstSample.input.startAt;
    const errors = trips.previewTrip(secondSample.input).errors;
    assert(errors.some((message) => message.includes("Автомобіль") && message.includes("зайнятий рейсом")));
    assert(errors.some((message) => message.includes("Водій") && message.includes("зайнятий рейсом")));
    expectValidation(() => trips.create(secondSample.input));
  } finally {
    removeSampleTrip(firstSample, trip);
    removeSampleTrip(secondSample, null);
  }
});
await run("Евристика маршруту зберігає завантаження перед розвантаженням", () => {
  const sample = sampleTrip({ stops: [] });
  try {
    const preview = trips.previewTrip(sample.input);
    assert(preview.stops.indexOf(sample.order.originId) < preview.stops.indexOf(sample.order.destinationId));
    assert(preview.metrics?.routeDistanceKm > 0);
    assert(preview.metrics?.fuelCost >= 0);
  } finally {
    removeSampleTrip(sample, null);
  }
});
await run("Рейс синхронізує статус заявки та звільняє ресурси після завершення", () => {
  const startAt = new Date(Date.now() - 60_000).toISOString();
  const sample = sampleTrip({ startAt });
  let trip;
  try {
    trip = trips.create(sample.input);
    assert(orders.get(sample.order.id).status === "Призначена на рейс");
    trips.transitionStatus(trip.id, trips.TRIP_STATUSES.inTransit);
    assert(orders.get(sample.order.id).status === "У дорозі");
    finishTrip(trips.get(trip.id));
    assert(orders.get(sample.order.id).status === "Доставлена");
    assert(vehicles.get(trip.vehicleId).condition === "available");
    assert(drivers.get(trip.driverId).status === "available");
    assert(trackingEvents.list().some((event) => event.tripId === trip.id && event.status === "Доставлена"));
  } finally {
    removeSampleTrip(sample, trip);
  }
});
await run("Скасування запланованого рейсу повертає заявку до підтверджених", () => {
  const sample = sampleTrip();
  let trip;
  try {
    trip = trips.create(sample.input);
    trips.transitionStatus(trip.id, trips.TRIP_STATUSES.cancelled);
    assert(orders.get(sample.order.id).status === "Підтверджена");
    assert(vehicles.get(trip.vehicleId).condition === "available");
    assert(drivers.get(trip.driverId).status === "available");
  } finally {
    removeSampleTrip(sample, trip);
  }
});
await run("Рейс із майбутнім виїздом не можна передчасно відмітити як «У дорозі»", () => {
  const sample = sampleTrip();
  let trip;
  try {
    trip = trips.create(sample.input);
    expectValidation(() => trips.transitionStatus(trip.id, trips.TRIP_STATUSES.inTransit));
    assert(orders.get(sample.order.id).status === "Призначена на рейс");
  } finally {
    removeSampleTrip(sample, trip);
  }
});
await run("Рейс у дорозі не можна скасувати", () => {
  const sample = sampleTrip({ startAt: new Date(Date.now() - 60_000).toISOString() });
  let trip;
  try {
    trip = trips.create(sample.input);
    trips.transitionStatus(trip.id, trips.TRIP_STATUSES.inTransit);
    expectValidation(() => trips.transitionStatus(trip.id, trips.TRIP_STATUSES.cancelled));
    finishTrip(trips.get(trip.id));
  } finally {
    removeSampleTrip(sample, trip);
  }
});
await run("Імітація руху збільшує прогрес і створює події відстеження", () => {
  const sample = sampleTrip({ startAt: new Date(Date.now() - 60_000).toISOString() });
  let trip;
  try {
    trip = trips.create(sample.input);
    trips.transitionStatus(trip.id, trips.TRIP_STATUSES.inTransit);
    const previousProgress = getTripProgress(trips.get(trip.id));
    const previousEventIds = new Set(trackingEvents.list().map((event) => event.id));
    const updated = trips.simulateMovement(trip.id);
    const createdEvents = trackingEvents.list().filter((event) => (
      event.tripId === trip.id && !previousEventIds.has(event.id)
    ));
    assert(getTripProgress(updated) > previousProgress);
    assert(createdEvents.length === sample.input.orderIds.length);
    assert(Boolean(createdEvents[0]?.locationId));
    finishTrip(trips.get(trip.id));
  } finally {
    if (trip && trips.get(trip.id)?.status === trips.TRIP_STATUSES.inTransit) {
      finishTrip(trips.get(trip.id));
    }
    removeSampleTrip(sample, trip);
  }
});
await run("Подія відстеження проходить перевірку зв'язків", () => {
  const order = orders.list()[0];
  const event = trackingEvents.create({
    orderId: order.id,
    status: order.status,
    message: "Тестова подія",
    occurredAt: "2031-02-03T09:00:00.000Z",
  });
  try {
    assert(trackingEvents.get(event.id).orderId === order.id);
  } finally {
    trackingEvents.remove(event.id);
  }
});
await run("CRUD-операція створює запис у журналі аудиту", () => {
  const client = clients.create(sampleClient());
  try {
    assert(audit.list().some((event) => event.entityId === client.id && event.action === "create"));
  } finally {
    clients.remove(client.id);
  }
});
await run("Обгортка сховища підтримує get/set/remove", () => {
  storeSet("testTemporaryKey", { value: 42 });
  assert(storeGet("testTemporaryKey").value === 42);
  assert(storeRemove("testTemporaryKey") === true);
  assert(storeGet("testTemporaryKey", null) === null);
});
await run("Сховище зберігає актуальну версію схеми", () => {
  assert(localStorage.getItem(STORE_KEYS.version) === String(SCHEMA_VERSION));
});
await run("Сховище відхиляє запис, що перевищує безпечну квоту", () => {
  try {
    storeSet("testOversizedValue", "x".repeat(2_100_000));
  } catch (error) {
    assert(error instanceof StorageQuotaError, `Очікувалася StorageQuotaError, отримано ${error.name}.`);
    return;
  }
  throw new Error("Перевищення квоти не було відхилено.");
});
await run("Невідома версія схеми відновлює seed", () => {
  const previousData = localStorage.getItem(STORE_KEYS.data);
  const previousVersion = localStorage.getItem(STORE_KEYS.version);
  try {
    localStorage.setItem(STORE_KEYS.version, String(SCHEMA_VERSION + 1));
    assert(initializeStore(), "Сховище не виявило невідому версію.");
    assert(getRecoveryNotice()?.reason === "schema-version", "Причину відновлення версії не зафіксовано.");
    assert(clients.list().length === 12);
  } finally {
    if (previousData === null) localStorage.removeItem(STORE_KEYS.data);
    else localStorage.setItem(STORE_KEYS.data, previousData);
    if (previousVersion === null) localStorage.removeItem(STORE_KEYS.version);
    else localStorage.setItem(STORE_KEYS.version, previousVersion);
    initializeStore();
  }
});
await run("Пошкоджений JSON автоматично відновлюється з seed", () => {
  const previousData = localStorage.getItem(STORE_KEYS.data);
  const previousVersion = localStorage.getItem(STORE_KEYS.version);
  try {
    localStorage.setItem(STORE_KEYS.data, "{broken-json");
    const recovered = initializeStore();
    assert(recovered, "Сховище не повідомило про відновлення.");
    assert(getRecoveryNotice()?.reason === "invalid-json", "Причину відновлення не зафіксовано.");
    assert(clients.list().length === 12, "Початкові дані клієнтів не відновлено.");
    assert(orders.list().length === 30, "Початкові заявки не відновлено.");
  } finally {
    if (previousData === null) localStorage.removeItem(STORE_KEYS.data);
    else localStorage.setItem(STORE_KEYS.data, previousData);
    if (previousVersion === null) localStorage.removeItem(STORE_KEYS.version);
    else localStorage.setItem(STORE_KEYS.version, previousVersion);
    initializeStore();
  }
});
await run("Схема 5 мігрує без втрати робочих даних", () => {
  const previousData = localStorage.getItem(STORE_KEYS.data);
  const previousVersion = localStorage.getItem(STORE_KEYS.version);
  const legacyState = JSON.parse(previousData);
  const firstClientName = legacyState.clients[0].name;
  delete legacyState.users;
  for (const trip of legacyState.trips) delete trip.completedStops;
  try {
    localStorage.setItem(STORE_KEYS.data, JSON.stringify(legacyState));
    localStorage.setItem(STORE_KEYS.version, "5");
    assert(initializeStore(), "Міграцію старої схеми не було виконано.");
    assert(clients.list()[0].name === firstClientName, "Під час міграції змінилися дані клієнта.");
    assert(storeGet("users").length === 0, "У старому сховищі не було створено порожню колекцію акаунтів.");
    assert(trips.list().every((trip) => Array.isArray(trip.completedStops)), "Не всім рейсам додано стан зупинок.");
    assert(getRecoveryNotice()?.reason === "schema-migration", "Причину міграції не зафіксовано.");
  } finally {
    if (previousData === null) localStorage.removeItem(STORE_KEYS.data);
    else localStorage.setItem(STORE_KEYS.data, previousData);
    if (previousVersion === null) localStorage.removeItem(STORE_KEYS.version);
    else localStorage.setItem(STORE_KEYS.version, previousVersion);
    initializeStore();
  }
});
await run("KPI точно агрегують заявки, доставки, вчасність, дохід і завантаження", () => {
  const at = (day, hour) => new Date(2030, 0, day, hour).toISOString();
  const fixture = {
    orders: [
      { id: "o1", clientId: "c1", status: "Доставлена", cost: 100, createdAt: at(1, 7) },
      { id: "o2", clientId: "c2", status: "Доставлена", cost: 250, createdAt: at(2, 7) },
      { id: "o3", clientId: "c1", status: "У дорозі", cost: 300, createdAt: at(15, 9) },
    ],
    trips: [
      { id: "t1", orderIds: ["o1"], vehicleId: "v1", driverId: "d1", status: "Завершено", startAt: at(1, 8), endAt: at(1, 14), durationMinutes: 360, loadPercent: 50, routeDistanceKm: 100, fuelConsumptionL: 20 },
      { id: "t2", orderIds: ["o2"], vehicleId: "v1", driverId: "d1", status: "Завершено", startAt: at(2, 8), endAt: at(2, 10), durationMinutes: 60, loadPercent: 40, routeDistanceKm: 50, fuelConsumptionL: 10 },
      { id: "t3", orderIds: ["o3"], vehicleId: "v1", driverId: "d1", status: "У дорозі", startAt: at(10, 8), endAt: at(10, 9), durationMinutes: 60, loadPercent: 60, routeDistanceKm: 30, fuelConsumptionL: 6 },
    ],
    vehicles: [
      { id: "v1", plate: "AA1000AA", make: "Марка", condition: "in_transit", nextMaintenance: "2030-03-01" },
      { id: "v2", plate: "BB2000BB", make: "Марка", condition: "maintenance", nextMaintenance: "2030-01-20" },
    ],
    trackingEvents: [
      { orderId: "o1", status: "Доставлена", occurredAt: at(1, 13) },
      { orderId: "o2", status: "Доставлена", occurredAt: at(2, 10) },
    ],
    clients: [{ id: "c1", name: "Клієнт 1" }, { id: "c2", name: "Клієнт 2" }],
    drivers: [{ id: "d1", name: "Водій 1" }],
    startDate: "2030-01-01",
    endDate: "2030-01-31",
    now: new Date(2030, 0, 15, 12),
  };
  const kpis = calculateDashboardKpis(fixture);
  assert(kpis.ordersToday === 1 && kpis.inTransitOrders === 1);
  assert(kpis.deliveredThisMonth === 2 && kpis.revenue === 350);
  assert(kpis.onTimePercent === 50 && kpis.fleetLoadPercent === 60);
});
await run("Часові ряди правильно групують дохід і завершені рейси", () => {
  const at = (day, hour) => new Date(2030, 0, day, hour).toISOString();
  const input = {
    orders: [
      { id: "o1", status: "Доставлена", cost: 100 },
      { id: "o2", status: "Доставлена", cost: 250 },
    ],
    trips: [
      { id: "t1", orderIds: ["o1"], status: "Завершено", startAt: at(1, 8), durationMinutes: 360, endAt: at(1, 14) },
      { id: "t2", orderIds: ["o2"], status: "Завершено", startAt: at(2, 8), durationMinutes: 60, endAt: at(2, 10) },
    ],
    trackingEvents: [
      { orderId: "o1", status: "Доставлена", occurredAt: at(1, 13) },
      { orderId: "o2", status: "Доставлена", occurredAt: at(2, 10) },
    ],
    startDate: "2030-01-01",
    endDate: "2030-01-03",
  };
  const daily = aggregateTimeSeries({ ...input, granularity: "day" });
  assert(daily.length === 3);
  assert(daily[0].revenue === 100 && daily[0].transports === 1);
  assert(daily[1].revenue === 250 && daily[1].transports === 1);
  assert(daily[2].revenue === 0 && daily[2].transports === 0);
  const weekly = aggregateTimeSeries({ ...input, granularity: "week" });
  assert(weekly.length === 1 && weekly[0].revenue === 350 && weekly[0].transports === 2);
});
await run("Звіт за період та клієнтами використовує ті самі агрегати KPI", () => {
  const at = (day, hour) => new Date(2030, 0, day, hour).toISOString();
  const input = {
    orders: [
      { id: "o1", clientId: "c1", status: "Доставлена", cost: 100, createdAt: at(1, 7) },
      { id: "o2", clientId: "c2", status: "Доставлена", cost: 250, createdAt: at(2, 7) },
    ],
    trips: [
      { id: "t1", orderIds: ["o1"], status: "Завершено", startAt: at(1, 8), endAt: at(1, 14), durationMinutes: 360 },
      { id: "t2", orderIds: ["o2"], status: "Завершено", startAt: at(2, 8), endAt: at(2, 10), durationMinutes: 60 },
    ],
    trackingEvents: [
      { orderId: "o1", status: "Доставлена", occurredAt: at(1, 13) },
      { orderId: "o2", status: "Доставлена", occurredAt: at(2, 10) },
    ],
    clients: [{ id: "c1", name: "Клієнт 1" }, { id: "c2", name: "Клієнт 2" }],
    vehicles: [],
    drivers: [],
    startDate: "2030-01-01",
    endDate: "2030-01-31",
  };
  const period = buildReport("period", input);
  assert(period.rows[0][0] === 2 && period.rows[0][1] === 2 && period.rows[0][2] === 2);
  assert(period.rows[0][3] === 350 && period.rows[0][4] === 50);
  const clientRows = buildReport("clients", input).rows;
  assert(clientRows.length === 2 && clientRows[0][3] === 250);
  assert(getTopClients(input, 1)[0].name === "Клієнт 2");
});
await run("Звіт прострочень порівнює доставку з плановою тривалістю рейсу", () => {
  const at = (day, hour) => new Date(2030, 0, day, hour).toISOString();
  const input = {
    orders: [
      { id: "late-delivered", number: "ЗЯВ-20300102-0001", status: "Доставлена" },
      { id: "late-active", number: "ЗЯВ-20300110-0001", status: "У дорозі" },
    ],
    trips: [
      { id: "t1", orderIds: ["late-delivered"], status: "Завершено", startAt: at(2, 8), durationMinutes: 60, endAt: at(2, 10) },
      { id: "t2", orderIds: ["late-active"], status: "У дорозі", startAt: at(10, 8), durationMinutes: 60, endAt: at(10, 9) },
    ],
    trackingEvents: [{ orderId: "late-delivered", status: "Доставлена", occurredAt: at(2, 10) }],
    now: new Date(2030, 0, 15, 12),
  };
  const result = buildReport("overdue", input);
  assert(result.rows.length === 2);
  assert(result.rows.some((row) => row[0] === "ЗЯВ-20300102-0001" && row[4] === 1));
  assert(result.rows.some((row) => row[0] === "ЗЯВ-20300110-0001"));
});
await run("Звіт ТО розрізняє наближення й прострочення", () => {
  const report = buildReport("maintenance", {
    vehicles: [
      { plate: "AA1000AA", make: "Марка", nextMaintenance: "2030-01-20" },
      { plate: "BB2000BB", make: "Марка", nextMaintenance: "2030-01-10" },
      { plate: "CC3000CC", make: "Марка", nextMaintenance: "2030-02-01" },
    ],
    now: new Date(2030, 0, 15, 12),
  });
  assert(report.rows.length === 2);
  assert(report.rows.some((row) => row[3] === "ТО скоро"));
  assert(report.rows.some((row) => row[3] === "Прострочене ТО"));
});
await run("Порожні дані не ділять KPI на нуль, витрата пального підсумовується за авто", () => {
  const empty = calculateDashboardKpis({
    orders: [],
    trips: [],
    vehicles: [],
    trackingEvents: [],
    startDate: "2030-01-01",
    endDate: "2030-01-31",
    now: new Date(2030, 0, 15),
  });
  assert(empty.revenue === 0 && empty.onTimePercent === null && empty.fleetLoadPercent === null);
  const fuel = getVehicleFuelData({
    vehicles: [{ id: "v1", plate: "AA1000AA" }],
    trips: [
      { vehicleId: "v1", status: "Завершено", startAt: "2030-01-02T12:00:00Z", fuelConsumptionL: 12.5 },
      { vehicleId: "v1", status: "Заплановано", startAt: "2030-01-03T12:00:00Z", fuelConsumptionL: 3.5 },
    ],
    startDate: "2030-01-01",
    endDate: "2030-01-31",
  });
  assert(fuel.length === 1 && fuel[0].value === 16);
  assert(getVehicleLoadData({
    vehicles: [{ id: "v1", plate: "AA1000AA", condition: "in_transit" }],
    trips: [{ vehicleId: "v1", status: "У дорозі", loadPercent: 75 }],
  })[0].value === 75);
});
await run("Перевірка дат відхиляє обернений діапазон", () => {
  try {
    calculateDashboardKpis({
      orders: [],
      trips: [],
      vehicles: [],
      trackingEvents: [],
      startDate: "2030-01-31",
      endDate: "2030-01-01",
    });
  } catch (error) {
    assert(error instanceof RangeError);
    return;
  }
  throw new Error("Некоректний діапазон дат не було відхилено.");
});

try {
  if (originalData === null) localStorage.removeItem(STORE_KEYS.data);
  else localStorage.setItem(STORE_KEYS.data, originalData);
  if (originalVersion === null) localStorage.removeItem(STORE_KEYS.version);
  else localStorage.setItem(STORE_KEYS.version, originalVersion);
  initializeStore();
  results.push({ name: "Тестовий прогін не змінює дані застосунку", passed: true, details: "Стан до тестів відновлено." });
} catch (error) {
  results.push({
    name: "Тестовий прогін не змінює дані застосунку",
    passed: false,
    details: error instanceof Error ? error.message : String(error),
  });
}

results.forEach(addResultRow);
const passed = results.filter((result) => result.passed).length;
const failed = results.length - passed;
summary.textContent = `${passed} із ${results.length} перевірок пройдено; помилок: ${failed}.`;
summary.classList.toggle("test-summary--fail", failed > 0);
}
