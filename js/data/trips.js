import {
  createDocumentNumber,
  createEntityService,
  requireReferences,
  requireUnused,
  ValidationError,
} from "./entity-service.js";
import { requireRole, ROLES } from "../core/auth.js";
import * as drivers from "./drivers.js";
import * as locations from "./locations.js";
import * as orders from "./orders.js";
import { calculateTripMetrics, suggestStopOrder } from "./route-planning.js";
import * as settings from "./settings.js";
import { getTripPosition, getTripProgress } from "./trip-progress.js";
import * as trackingEvents from "./tracking-events.js";
import * as vehicles from "./vehicles.js";

export const TRIP_STATUSES = Object.freeze({
  planned: "Заплановано",
  inTransit: "У дорозі",
  completed: "Завершено",
  cancelled: "Скасовано",
});

const ACTIVE_STATUSES = [TRIP_STATUSES.planned, TRIP_STATUSES.inTransit];
const STATUS_TRANSITIONS = Object.freeze({
  [TRIP_STATUSES.planned]: [TRIP_STATUSES.inTransit, TRIP_STATUSES.cancelled],
  [TRIP_STATUSES.inTransit]: [TRIP_STATUSES.completed],
  [TRIP_STATUSES.completed]: [],
  [TRIP_STATUSES.cancelled]: [],
});

const service = createEntityService({
  collection: "trips",
  permissions: {
    update: [ROLES.dispatcher, ROLES.driver, ROLES.admin],
  },
  generateNumber: true,
  schema: {
    id: { type: "string", required: true },
    number: { type: "string", required: true, pattern: /^ЗЯВ-\d{8}-\d{4}$/, documentNumber: true },
    vehicleId: { type: "string", required: true },
    driverId: { type: "string", required: true },
    orderIds: { type: "array", required: true, minItems: 1, itemType: "string", uniqueItems: true },
    stops: { type: "array", required: true, minItems: 2, itemType: "string", uniqueItems: true },
    completedStops: { type: "array", required: true, itemType: "string", uniqueItems: true },
    startAt: { type: "string", required: true, dateTime: true },
    endAt: { type: "string", required: true, dateTime: true },
    routeDistanceKm: { type: "number", required: true, min: 0.01, max: 100000 },
    estimatedDurationHours: { type: "number", required: true, min: 0.01, max: 1000 },
    durationMinutes: { type: "number", required: true, min: 1, max: 60000, integer: true },
    averageSpeedKmh: { type: "number", required: true, min: 20, max: 120 },
    totalWeightTons: { type: "number", required: true, min: 0.01, max: 1000 },
    totalVolumeM3: { type: "number", required: true, min: 0.01, max: 3000 },
    weightUtilizationPercent: { type: "number", required: true, min: 0, max: 100 },
    volumeUtilizationPercent: { type: "number", required: true, min: 0, max: 100 },
    loadPercent: { type: "number", required: true, min: 0, max: 100 },
    fuelConsumptionL: { type: "number", required: true, min: 0, max: 10000 },
    fuelPricePerLiter: { type: "number", required: true, min: 0.01, max: 1000 },
    fuelCost: { type: "number", required: true, min: 0, max: 10000000 },
    simulatedProgressPercent: { type: "number", required: true, min: 0, max: 100 },
    status: { type: "string", required: true, values: Object.values(TRIP_STATUSES) },
    createdAt: { type: "string", dateTime: true },
    updatedAt: { type: "string", dateTime: true },
  },
  uniqueFields: ["number"],
  uniqueAcross: { number: "orders" },
  validateEntity: (trip) => {
    requireReferences([
      ["vehicles", trip.vehicleId, "транспорт"],
      ["drivers", trip.driverId, "водій"],
      ...trip.orderIds.map((id) => ["orders", id, "заявка"]),
      ...trip.stops.map((id) => ["locations", id, "зупинка маршруту"]),
    ]);
    if (Date.parse(trip.endAt) <= Date.parse(trip.startAt)) {
      throw new ValidationError("Час завершення рейсу має бути пізніше часу початку.");
    }
    if (trip.loadPercent > 100) {
      throw new ValidationError("Завантаження автомобіля не може перевищувати 100%.");
    }
    if (trip.completedStops.length > trip.stops.length
      || trip.completedStops.some((stopId, index) => stopId !== trip.stops[index])) {
      throw new ValidationError("Відмічені зупинки мають відповідати послідовному початку маршруту.");
    }
  },
  beforeRemove: (trip) => requireUnused(
    "trackingEvents",
    (event) => event.tripId === trip.id,
    "Рейс не можна видалити, доки для нього зберігаються події відстеження.",
  ),
});

function getAssignments(input) {
  const ids = Array.isArray(input.orderIds) ? input.orderIds : [];
  return ids.map((id) => orders.get(id)).filter(Boolean);
}

function preparePlan(input, excludedTripId = null) {
  const errors = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { errors: ["Дані рейсу мають бути об'єктом."] };
  }

  const vehicle = vehicles.get(input.vehicleId);
  const driver = drivers.get(input.driverId);
  const selectedOrders = getAssignments(input);
  if (!vehicle) errors.push("Оберіть наявний автомобіль.");
  if (!driver) errors.push("Оберіть наявного водія.");
  if (!Array.isArray(input.orderIds) || input.orderIds.length === 0) {
    errors.push("Додайте до рейсу принаймні одну заявку.");
  } else if (selectedOrders.length !== input.orderIds.length) {
    errors.push("Одна або кілька заявок більше не існують.");
  }
  if (new Set(input.orderIds || []).size !== (input.orderIds || []).length) {
    errors.push("Список заявок містить повтори.");
  }
  for (const order of selectedOrders) {
    if (order.status !== "Підтверджена") {
      errors.push(`Заявка ${order.number} має статус «${order.status}»; призначати можна лише підтверджені заявки.`);
    }
  }

  let stops = Array.isArray(input.stops) ? [...input.stops] : [];
  if (stops.length === 0 && selectedOrders.length > 0) {
    try {
      stops = suggestStopOrder(input.orderIds, orders.list(), locations.list());
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "Не вдалося побудувати маршрут.");
    }
  }

  if (selectedOrders.length > 0 && stops.length > 0) {
    const requiredStops = new Set(selectedOrders.flatMap((order) => [order.originId, order.destinationId]));
    const actualStops = new Set(stops);
    if (stops.length !== actualStops.size) errors.push("Маршрут містить повторні зупинки.");
    if (requiredStops.size !== actualStops.size || [...requiredStops].some((id) => !actualStops.has(id))) {
      errors.push("Маршрут має містити пункти завантаження й розвантаження всіх заявок.");
    }
    for (const order of selectedOrders) {
      if (stops.indexOf(order.originId) === -1 || stops.indexOf(order.destinationId) === -1
        || stops.indexOf(order.originId) >= stops.indexOf(order.destinationId)) {
        errors.push(`Для заявки ${order.number} завантаження має передувати розвантаженню.`);
      }
    }
  }

  const startTime = typeof input.startAt === "string" ? Date.parse(input.startAt) : NaN;
  if (!Number.isFinite(startTime)) errors.push("Вкажіть коректні дату й час виїзду.");

  let metrics = null;
  let endAt = null;
  if (vehicle && selectedOrders.length > 0 && stops.length > 1) {
    try {
      metrics = calculateTripMetrics({
        stops,
        orderIds: input.orderIds,
        orderRecords: orders.list(),
        locationRecords: locations.list(),
        vehicle,
        settings: settings.getSettings(),
      });
      if (metrics.totalWeightTons > vehicle.capacityTons) {
        errors.push(`Сумарна вага ${metrics.totalWeightTons} т перевищує вантажопідйомність ${vehicle.capacityTons} т.`);
      }
      if (metrics.totalVolumeM3 > vehicle.volumeM3) {
        errors.push(`Сумарний об'єм ${metrics.totalVolumeM3} м³ перевищує об'єм кузова ${vehicle.volumeM3} м³.`);
      }
      if (metrics.loadPercent > 100) {
        errors.push(`Завантаження ${metrics.loadPercent}% перевищує місткість автомобіля.`);
      }
      if (Number.isFinite(startTime)) {
        endAt = new Date(startTime + metrics.durationMinutes * 60_000).toISOString();
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "Не вдалося розрахувати маршрут рейсу.");
    }
  }

  if (vehicle?.condition === "maintenance") {
    errors.push(`Автомобіль ${vehicle.plate} перебуває на технічному обслуговуванні.`);
  }
  if (driver?.status === "inactive") errors.push(`Водій ${driver.name} неактивний і не може бути призначений.`);

  if (vehicle && driver && Number.isFinite(startTime) && endAt) {
    const endTime = Date.parse(endAt);
    const trips = service.list().filter((trip) => trip.id !== excludedTripId && ACTIVE_STATUSES.includes(trip.status));
    const vehicleConflicts = trips.filter((trip) => trip.vehicleId === vehicle.id
      && startTime < Date.parse(trip.endAt) && Date.parse(trip.startAt) < endTime);
    const driverConflicts = trips.filter((trip) => trip.driverId === driver.id
      && startTime < Date.parse(trip.endAt) && Date.parse(trip.startAt) < endTime);

    for (const trip of vehicleConflicts) {
      errors.push(`Автомобіль ${vehicle.plate} зайнятий рейсом ${trip.number} у вибраний час.`);
    }
    for (const trip of driverConflicts) {
      errors.push(`Водій ${driver.name} зайнятий рейсом ${trip.number} у вибраний час.`);
    }

    if (vehicle.condition === "in_transit" && !trips.some((trip) => (
      trip.vehicleId === vehicle.id
      && trip.status === TRIP_STATUSES.inTransit
      && Date.parse(trip.endAt) <= startTime
    ))) {
      errors.push(`Автомобіль ${vehicle.plate} зараз у рейсі; перевірте час його повернення.`);
    }
    if (driver.status === "on_trip" && !trips.some((trip) => (
      trip.driverId === driver.id
      && trip.status === TRIP_STATUSES.inTransit
      && Date.parse(trip.endAt) <= startTime
    ))) {
      errors.push(`Водій ${driver.name} зараз у рейсі; перевірте час його повернення.`);
    }
  }

  return { errors: [...new Set(errors)], vehicle, driver, selectedOrders, stops, metrics, endAt };
}

export function previewTrip(input) {
  const plan = preparePlan(input);
  return {
    stops: plan.stops || [],
    metrics: plan.metrics || null,
    endAt: plan.endAt || null,
    errors: plan.errors,
  };
}

export const { list, get, remove } = service;
export { createDocumentNumber };

export function getAllowedNextStatuses(status) {
  return [...(STATUS_TRANSITIONS[status] || [])];
}

export function create(input) {
  requireRole([ROLES.dispatcher, ROLES.admin]);
  if (input?.status !== undefined && input.status !== TRIP_STATUSES.planned) {
    throw new ValidationError("Новий рейс можна створити лише зі статусом «Заплановано».");
  }
  const plan = preparePlan(input);
  if (plan.errors.length > 0) throw new ValidationError(plan.errors.join("\n"));

  const trip = service.create({
    ...input,
    stops: plan.stops,
    completedStops: [],
    endAt: plan.endAt,
    ...plan.metrics,
    simulatedProgressPercent: 0,
    status: TRIP_STATUSES.planned,
  });
  for (const order of plan.selectedOrders) {
    orders.transitionStatus(order.id, "Призначена на рейс", {
      tripId: trip.id,
      locationId: order.originId,
      message: `Заявку призначено на рейс ${trip.number}.`,
    });
  }
  return trip;
}

export function update(id, changes) {
  requireRole([ROLES.dispatcher, ROLES.admin]);
  const current = service.get(id);
  if (!current) return null;
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
    throw new ValidationError("Дані рейсу для оновлення мають бути об'єктом.");
  }
  if (Object.hasOwn(changes, "status") && changes.status !== current.status) {
    throw new ValidationError("Статус рейсу змінюється лише через дозволений перехід.");
  }
  const immutableFields = [
    "vehicleId", "driverId", "orderIds", "stops", "startAt", "endAt", "routeDistanceKm",
    "estimatedDurationHours", "durationMinutes", "averageSpeedKmh", "totalWeightTons", "totalVolumeM3",
    "weightUtilizationPercent", "volumeUtilizationPercent", "loadPercent", "fuelConsumptionL",
    "fuelPricePerLiter", "fuelCost", "simulatedProgressPercent",
  ];
  if (immutableFields.some((field) => Object.hasOwn(changes, field) && changes[field] !== current[field])) {
    throw new ValidationError("План і розраховані показники рейсу не редагуються після призначення.");
  }
  return service.update(id, changes);
}

export function transitionStatus(id, nextStatus) {
  const session = requireRole([ROLES.dispatcher, ROLES.driver, ROLES.admin]);
  const trip = service.get(id);
  if (!trip) return null;
  if (session.role === ROLES.driver && trip.driverId !== session.driverId) {
    throw new ValidationError("Водій може змінювати статус лише власного рейсу.");
  }
  if (session.role === ROLES.driver && nextStatus === TRIP_STATUSES.cancelled) {
    throw new ValidationError("Водій не може скасувати рейс.");
  }
  if (!STATUS_TRANSITIONS[trip.status]?.includes(nextStatus)) {
    throw new ValidationError(`Недопустимий перехід статусу рейсу «${trip.status}» → «${nextStatus}».`);
  }

  const occurredAt = new Date().toISOString();
  if (nextStatus === TRIP_STATUSES.inTransit && Date.parse(trip.startAt) > Date.parse(occurredAt)) {
    throw new ValidationError(`Рейс заплановано на ${trip.startAt}; виїзд поки не може бути відмічений.`);
  }

  if (nextStatus === TRIP_STATUSES.inTransit) {
    const updated = service.updateWorkflow(id, { status: nextStatus, updatedAt: occurredAt }, [ROLES.dispatcher, ROLES.driver, ROLES.admin]);
    vehicles.updateForTrip(trip.vehicleId, { condition: "in_transit" }, trip.id);
    drivers.updateForTrip(trip.driverId, { status: "on_trip" }, trip.id);
    for (const orderId of trip.orderIds) {
      orders.transitionStatus(orderId, "У дорозі", {
        tripId: trip.id,
        locationId: trip.stops[0],
        message: `Рейс ${trip.number} вирушив; заявка перебуває в дорозі.`,
      });
    }
    return updated;
  }

  if (nextStatus === TRIP_STATUSES.completed) {
    if (trip.completedStops.length !== trip.stops.length) {
      throw new ValidationError("Перед завершенням рейсу необхідно відмітити всі зупинки маршруту.");
    }
    const updated = service.updateWorkflow(id, { status: nextStatus, endAt: occurredAt, updatedAt: occurredAt }, [ROLES.dispatcher, ROLES.driver, ROLES.admin]);
    for (const orderId of trip.orderIds) {
      const order = orders.get(orderId);
      if (order.status !== "Доставлена") {
        orders.transitionStatus(orderId, "Доставлена", {
          tripId: trip.id,
          locationId: order.destinationId,
          message: `Рейс ${trip.number} завершено; вантаж доставлено.`,
        });
      }
    }
    vehicles.updateForTrip(trip.vehicleId, { condition: "available" }, trip.id);
    drivers.updateForTrip(trip.driverId, { status: "available" }, trip.id);
    return updated;
  }

  const cancelled = service.updateWorkflow(id, { status: nextStatus, updatedAt: occurredAt }, [ROLES.dispatcher, ROLES.admin]);
  for (const orderId of trip.orderIds) {
    orders.releaseFromTrip(orderId, trip.id);
  }
  return cancelled;
}

export function getCurrentTrip(orderId) {
  const order = orders.get(orderId);
  if (!order) return null;
  const linkedTrips = service.list().filter((trip) => trip.orderIds.includes(orderId));
  if (order.status === "У дорозі" || order.status === "Призначена на рейс") {
    return linkedTrips
      .filter((trip) => [TRIP_STATUSES.planned, TRIP_STATUSES.inTransit].includes(trip.status))
      .sort((left, right) => right.startAt.localeCompare(left.startAt))[0] || null;
  }
  if (order.status === "Доставлена") {
    return linkedTrips
      .filter((trip) => trip.status === TRIP_STATUSES.completed)
      .sort((left, right) => right.endAt.localeCompare(left.endAt))[0] || null;
  }
  return null;
}

export function simulateMovement(id) {
  requireRole([ROLES.admin]);
  const trip = service.get(id);
  if (!trip) return null;
  if (trip.status !== TRIP_STATUSES.inTransit) {
    throw new ValidationError("Імітація руху доступна лише для рейсу «У дорозі».");
  }

  const currentProgress = getTripProgress(trip);
  if (currentProgress >= 100) {
    throw new ValidationError("Маршрут уже пройдено; завершіть рейс у розділі деталей.");
  }
  const linkedOrders = trip.orderIds.map((orderId) => orders.get(orderId));
  if (linkedOrders.some((order) => !order || order.status !== "У дорозі")) {
    throw new ValidationError("Усі заявки рейсу мають бути в статусі «У дорозі» для імітації.");
  }

  const occurredAt = new Date().toISOString();
  const simulatedProgressPercent = Math.min(100, Number((currentProgress + 20).toFixed(1)));
  const updated = service.updateWorkflow(id, { simulatedProgressPercent, updatedAt: occurredAt }, [ROLES.admin]);
  const position = getTripPosition(updated, locations.list());
  if (!position) {
    throw new ValidationError("Не вдалося визначити поточне положення рейсу за його пунктами.");
  }
  for (const order of linkedOrders) {
    trackingEvents.create({
      orderId: order.id,
      tripId: trip.id,
      locationId: position.locationId,
      status: order.status,
      message: `Імітація руху: пройдено ${simulatedProgressPercent}% маршруту.`,
      occurredAt,
    });
  }
  return updated;
}

export function advanceStop(id) {
  const session = requireRole([ROLES.dispatcher, ROLES.driver, ROLES.admin]);
  const trip = service.get(id);
  if (!trip) return null;
  if (session.role === ROLES.driver && trip.driverId !== session.driverId) {
    throw new ValidationError("Водій може відмічати зупинки лише власного рейсу.");
  }
  if (trip.status !== TRIP_STATUSES.inTransit) {
    throw new ValidationError("Зупинки можна відмічати лише для рейсу «У дорозі».");
  }
  const nextIndex = trip.completedStops.length;
  const locationId = trip.stops[nextIndex];
  if (!locationId) throw new ValidationError("Усі зупинки цього рейсу вже відмічені.");

  const location = locations.get(locationId);
  const occurredAt = new Date().toISOString();
  let distanceCovered = 0;
  for (let index = 1; index <= nextIndex; index += 1) {
    distanceCovered += locations.distanceBetween(trip.stops[index - 1], trip.stops[index]);
  }
  const routeProgress = Number(Math.min(100, (distanceCovered / trip.routeDistanceKm) * 100).toFixed(1));
  const progress = Math.max(getTripProgress(trip), routeProgress);
  const updated = service.updateWorkflow(id, {
    completedStops: [...trip.completedStops, locationId],
    simulatedProgressPercent: progress,
    updatedAt: occurredAt,
  }, [ROLES.dispatcher, ROLES.driver, ROLES.admin]);

  for (const orderId of trip.orderIds) {
    const order = orders.get(orderId);
    if (order.destinationId === locationId && order.status === "У дорозі") {
      orders.transitionStatus(order.id, "Доставлена", {
        tripId: trip.id,
        locationId,
        message: `Вантаж прибув до пункту ${location.name}; доставку підтверджено.`,
      });
    } else {
      trackingEvents.create({
        orderId: order.id,
        tripId: trip.id,
        locationId,
        status: order.status,
        message: `Рейс прибув до пункту ${location.name}.`,
        occurredAt,
      });
    }
  }
  return updated;
}
