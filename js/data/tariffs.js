import { createEntityService, requireUnused } from "./entity-service.js";

const service = createEntityService({
  collection: "tariffs",
  schema: {
    id: { type: "string", required: true },
    cargoType: { type: "string", required: true, values: ["standard", "fragile", "hazardous", "refrigerated"] },
    pricePerKm: { type: "number", required: true, min: 0, max: 100000 },
    pricePerTon: { type: "number", required: true, min: 0, max: 100000 },
    surchargeMultiplier: { type: "number", required: true, min: 1, max: 10 },
    minimumCost: { type: "number", required: true, min: 0, max: 1000000 },
    createdAt: { type: "string", dateTime: true },
  },
  uniqueFields: ["cargoType"],
  beforeRemove: (tariff) => requireUnused(
    "orders",
    (order) => order.cargoType === tariff.cargoType,
    "Тариф не можна видалити, доки для цього типу вантажу існують заявки.",
  ),
});

export const { list, get, create, update, remove } = service;
