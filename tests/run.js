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
import * as tariffs from "../js/data/tariffs.js";
import * as trackingEvents from "../js/data/tracking-events.js";
import * as trips from "../js/data/trips.js";
import * as vehicles from "../js/data/vehicles.js";
import { ValidationError } from "../js/data/entity-service.js";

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
    trips.transitionStatus(trip.id, trips.TRIP_STATUSES.completed);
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
    trips.transitionStatus(trip.id, trips.TRIP_STATUSES.completed);
  } finally {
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
