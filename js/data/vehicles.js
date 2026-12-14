import { createEntityService, requireUnused } from "./entity-service.js";
import { get as storeGet } from "../core/store.js";
import { requireRole, ROLES } from "../core/auth.js";

const service = createEntityService({
  collection: "vehicles",
  permissions: {
    update: [ROLES.dispatcher, ROLES.driver, ROLES.admin],
  },
  schema: {
    id: { type: "string", required: true },
    plate: { type: "string", required: true, pattern: /^[A-ZА-ЯІЇЄ0-9-]{5,12}$/i },
    make: { type: "string", required: true, minLength: 2, maxLength: 80 },
    type: {
      type: "string",
      required: true,
      values: ["van", "box_truck", "flatbed", "refrigerated", "tanker", "container", "semi_trailer", "dump_truck"],
    },
    capacityTons: { type: "number", required: true, min: 0.1, max: 100 },
    volumeM3: { type: "number", required: true, min: 0.1, max: 300 },
    fuelConsumptionLPer100Km: { type: "number", required: true, min: 0, max: 100 },
    condition: { type: "string", required: true, values: ["available", "in_transit", "maintenance"] },
    nextMaintenance: { type: "string", required: true, dateOnly: true },
    createdAt: { type: "string", dateTime: true },
  },
  uniqueFields: ["plate"],
  beforeRemove: (vehicle) => requireUnused(
    "trips",
    (trip) => trip.vehicleId === vehicle.id,
    "Транспорт не можна видалити, доки він пов'язаний із рейсом.",
  ),
});

export const { list, get, create, remove } = service;

export function update(id, changes) {
  requireRole([ROLES.dispatcher, ROLES.admin]);
  return service.update(id, changes);
}

export function updateForTrip(id, changes, tripId) {
  const session = requireRole([ROLES.dispatcher, ROLES.driver, ROLES.admin]);
  if (session.role === ROLES.driver) {
    const trip = storeGet("trips", []).find((item) => (
      item.id === tripId && item.driverId === session.driverId && item.vehicleId === id
    ));
    const allowedCondition = trip && (
      (changes?.condition === "in_transit" && trip.status === "У дорозі")
      || (changes?.condition === "available" && trip.status === "Завершено")
    );
    if (!allowedCondition || Object.keys(changes).some((key) => key !== "condition")) {
      throw new Error("Водій може змінити лише стан автомобіля у межах власного рейсу.");
    }
  }
  return service.updateWorkflow(id, changes, [ROLES.dispatcher, ROLES.driver, ROLES.admin]);
}
