import { createEntityService, ValidationError } from "./entity-service.js";
import { ROLES } from "../core/auth.js";

const service = createEntityService({
  collection: "settings",
  permissions: {
    update: [ROLES.admin],
  },
  schema: {
    id: { type: "string", required: true, values: ["system"] },
    averageSpeedKmh: { type: "number", required: true, min: 20, max: 120 },
    fuelPricePerLiter: { type: "number", required: true, min: 0.01, max: 1000 },
    createdAt: { type: "string", dateTime: true },
    updatedAt: { type: "string", dateTime: true },
  },
});

export function getSettings() {
  const setting = service.get("system");
  if (!setting) throw new ValidationError("Налаштування рейсів не знайдено.");
  return setting;
}

export function updateSettings(changes) {
  const current = getSettings();
  return service.update(current.id, { ...changes, updatedAt: new Date().toISOString() });
}
