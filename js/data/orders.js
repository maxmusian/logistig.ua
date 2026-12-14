import {
  createDocumentNumber,
  createEntityService,
  requireReferences,
  requireUnused,
  ValidationError,
} from "./entity-service.js";
import { get as storeGet } from "../core/store.js";
import { requireRole, ROLES } from "../core/auth.js";
import * as locations from "./locations.js";
import { calculatePrice } from "./pricing.js";
import * as tariffs from "./tariffs.js";
import * as trackingEvents from "./tracking-events.js";

const ORDER_STATUSES = ["Нова", "Підтверджена", "Призначена на рейс", "У дорозі", "Доставлена", "Скасована"];
const STATUS_TRANSITIONS = Object.freeze({
  "Нова": ["Підтверджена", "Скасована"],
  "Підтверджена": ["Призначена на рейс", "Скасована"],
  "Призначена на рейс": ["У дорозі", "Скасована"],
  "У дорозі": ["Доставлена"],
  "Доставлена": [],
  "Скасована": [],
});

const service = createEntityService({
  collection: "orders",
  permissions: {
    create: [ROLES.guest, ROLES.dispatcher, ROLES.admin],
    update: [ROLES.dispatcher, ROLES.driver, ROLES.admin],
  },
  generateNumber: true,
  schema: {
    id: { type: "string", required: true },
    number: { type: "string", required: true, pattern: /^ЗЯВ-\d{8}-\d{4}$/, documentNumber: true },
    clientId: { type: "string", required: true },
    cargo: { type: "string", required: true, minLength: 2, maxLength: 200 },
    cargoType: { type: "string", required: true, values: ["standard", "fragile", "hazardous", "refrigerated"] },
    originId: { type: "string", required: true },
    destinationId: { type: "string", required: true },
    loadingDate: { type: "string", required: true, dateOnly: true },
    weightTons: { type: "number", required: true, min: 0.01, max: 100 },
    volumeM3: { type: "number", required: true, min: 0.01, max: 300 },
    packageCount: { type: "number", required: true, min: 1, max: 10000, integer: true },
    specialConditions: { type: "string", allowEmpty: true, maxLength: 500 },
    distanceKm: { type: "number", required: true, min: 0.01, max: 100000 },
    cost: { type: "number", required: true, min: 0, max: 100000000 },
    status: { type: "string", required: true, values: ORDER_STATUSES },
    createdAt: { type: "string", required: true, dateTime: true },
    updatedAt: { type: "string", dateTime: true },
  },
  uniqueFields: ["number"],
  uniqueAcross: { number: "trips" },
  validateEntity: (order, records, currentId) => {
    requireReferences([
      ["clients", order.clientId, "клієнт"],
      ["locations", order.originId, "пункт відправлення"],
      ["locations", order.destinationId, "пункт призначення"],
    ]);
    if (order.originId === order.destinationId) {
      throw new ValidationError("Пункти відправлення та призначення мають відрізнятися.");
    }
    if (!currentId) {
      const expectedDistance = Number(locations.distanceBetween(order.originId, order.destinationId).toFixed(2));
      if (order.distanceKm !== expectedDistance) {
        throw new ValidationError("Відстань заявки має відповідати координатам вибраних пунктів.");
      }
      const tariff = tariffs.list().find((item) => item.cargoType === order.cargoType);
      const expectedCost = calculatePrice({
        distanceKm: expectedDistance,
        weightTons: order.weightTons,
        cargoType: order.cargoType,
      }, tariff).total;
      if (order.cost !== expectedCost) {
        throw new ValidationError("Вартість заявки має відповідати чинному тарифу.");
      }
    }
  },
  beforeRemove: (order) => requireUnused(
    "trips",
    (trip) => trip.orderIds.includes(order.id),
    "Заявку не можна видалити, доки вона включена до рейсу.",
  ) || requireUnused(
    "trackingEvents",
    (event) => event.orderId === order.id,
    "Заявку не можна видалити, доки для неї зберігаються події відстеження.",
  ),
});

function assertTransition(currentStatus, nextStatus) {
  if (!ORDER_STATUSES.includes(nextStatus) || !STATUS_TRANSITIONS[currentStatus]?.includes(nextStatus)) {
    throw new ValidationError(`Недопустимий перехід статусу «${currentStatus}» → «${nextStatus}».`);
  }
}

export const { list, get, remove } = service;
export { createDocumentNumber };

export function getAllowedNextStatuses(status) {
  return [...(STATUS_TRANSITIONS[status] || [])];
}

export function create(input) {
  requireRole([ROLES.guest, ROLES.dispatcher, ROLES.admin]);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ValidationError("Дані заявки мають бути об'єктом.");
  }
  if (input.status !== undefined && input.status !== "Нова") {
    throw new ValidationError("Нову заявку можна створити лише зі статусом «Нова».");
  }

  const order = service.create({ ...input, status: "Нова" });
  trackingEvents.create({
    orderId: order.id,
    status: order.status,
    locationId: order.originId,
    message: "Заявку створено.",
    occurredAt: order.createdAt,
  });
  return order;
}

export function update(id, changes) {
  requireRole([ROLES.dispatcher, ROLES.admin]);
  const current = service.get(id);
  const immutablePriceFields = ["originId", "destinationId", "cargoType", "weightTons", "distanceKm", "cost"];
  if (current && changes && typeof changes === "object"
    && immutablePriceFields.some((field) => Object.hasOwn(changes, field) && changes[field] !== current[field])) {
    throw new ValidationError("Маршрут, параметри ціни й зафіксована вартість заявки не редагуються.");
  }
  if (current && changes && typeof changes === "object"
    && Object.hasOwn(changes, "status") && changes.status !== current.status) {
    throw new ValidationError("Статус змінюється лише переходом, дозволеним бізнес-правилами.");
  }
  return service.update(id, changes);
}

export function transitionStatus(id, nextStatus, details = {}) {
  const session = requireRole([ROLES.dispatcher, ROLES.driver, ROLES.admin]);
  if (!details || typeof details !== "object" || Array.isArray(details)) {
    throw new ValidationError("Додаткові дані переходу мають бути об'єктом.");
  }
  const current = service.get(id);
  if (!current) return null;
  if (session.role === ROLES.driver) {
    const trip = storeGet("trips", []).find((item) => (
      item.id === details.tripId
      && item.driverId === session.driverId
      && item.orderIds.includes(current.id)
      && item.status === "У дорозі"
    ));
    const validDeparture = trip
      && nextStatus === "У дорозі"
      && current.status === "Призначена на рейс"
      && trip.stops.includes(details.locationId);
    const validDelivery = trip
      && nextStatus === "Доставлена"
      && current.destinationId === details.locationId
      && trip.stops.includes(details.locationId);
    if (!trip || (!validDeparture && !validDelivery)) {
      throw new ValidationError("Водій може відмітити доставку лише власної заявки на відповідній зупинці рейсу.");
    }
  }
  assertTransition(current.status, nextStatus);

  const occurredAt = new Date().toISOString();
  const updated = service.update(id, { status: nextStatus, updatedAt: occurredAt });
  trackingEvents.create({
    orderId: current.id,
    status: nextStatus,
    ...(details.tripId ? { tripId: details.tripId } : {}),
    ...(details.locationId ? { locationId: details.locationId } : {}),
    message: details.message || `Статус заявки змінено на «${nextStatus}».`,
    occurredAt,
  });
  return updated;
}

export function releaseFromTrip(id, tripId) {
  requireRole([ROLES.dispatcher, ROLES.admin]);
  const current = service.get(id);
  const trip = storeGet("trips", []).find((item) => item.id === tripId);
  if (!current) return null;
  if (!trip || trip.status !== "Скасовано" || !trip.orderIds.includes(id)) {
    throw new ValidationError("Заявку можна повернути до підтверджених лише після скасування її запланованого рейсу.");
  }
  if (current.status !== "Призначена на рейс") {
    throw new ValidationError(`Заявка ${current.number} не перебуває у стані призначення на рейс.`);
  }

  const occurredAt = new Date().toISOString();
  const updated = service.update(id, { status: "Підтверджена", updatedAt: occurredAt });
  trackingEvents.create({
    orderId: id,
    tripId,
    locationId: current.originId,
    status: "Підтверджена",
    message: `Рейс ${trip.number} скасовано; заявку повернуто до підтверджених.`,
    occurredAt,
  });
  return updated;
}
