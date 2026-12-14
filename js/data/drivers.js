import { createEntityService, requireUnused } from "./entity-service.js";
import { get as storeGet } from "../core/store.js";
import { requireRole, ROLES } from "../core/auth.js";

const service = createEntityService({
  collection: "drivers",
  permissions: {
    update: [ROLES.dispatcher, ROLES.driver, ROLES.admin],
  },
  schema: {
    id: { type: "string", required: true },
    name: { type: "string", required: true, minLength: 3, maxLength: 100 },
    licenseNumber: { type: "string", required: true, pattern: /^[A-Z]{2}-\d{6}$/ },
    licenseCategories: {
      type: "array",
      required: true,
      minItems: 1,
      itemType: "string",
      itemValues: ["C", "CE", "C1E"],
      uniqueItems: true,
    },
    status: { type: "string", required: true, values: ["available", "on_trip", "inactive"] },
    phone: { type: "string", required: true, pattern: /^\+380\d{9}$/ },
    createdAt: { type: "string", dateTime: true },
  },
  uniqueFields: ["licenseNumber", "phone"],
  beforeRemove: (driver) => requireUnused(
    "trips",
    (trip) => trip.driverId === driver.id,
    "Водія не можна видалити, доки він пов'язаний із рейсом.",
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
      item.id === tripId && item.driverId === session.driverId && item.driverId === id
    ));
    const allowedStatus = trip && (
      (changes?.status === "on_trip" && trip.status === "У дорозі")
      || (changes?.status === "available" && trip.status === "Завершено")
    );
    if (!allowedStatus || Object.keys(changes).some((key) => key !== "status")) {
      throw new Error("Водій може змінити лише власний статус у межах свого рейсу.");
    }
  }
  return service.updateWorkflow(id, changes, [ROLES.dispatcher, ROLES.driver, ROLES.admin]);
}
