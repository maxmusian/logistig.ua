import { createEntityService, requireUnused } from "./entity-service.js";

const service = createEntityService({
  collection: "vehicles",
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

export const { list, get, create, update, remove } = service;
