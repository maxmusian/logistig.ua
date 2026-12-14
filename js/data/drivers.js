import { createEntityService, requireUnused } from "./entity-service.js";

const service = createEntityService({
  collection: "drivers",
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

export const { list, get, create, update, remove } = service;
