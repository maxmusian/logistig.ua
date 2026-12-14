import { createEntityService, requireReferences } from "./entity-service.js";

const service = createEntityService({
  collection: "trackingEvents",
  schema: {
    id: { type: "string", required: true },
    orderId: { type: "string", required: true },
    tripId: { type: "string" },
    locationId: { type: "string" },
    status: {
      type: "string",
      required: true,
      values: ["Нова", "Підтверджена", "Призначена на рейс", "У дорозі", "Доставлена", "Скасована"],
    },
    message: { type: "string", required: true, maxLength: 500 },
    occurredAt: { type: "string", required: true, dateTime: true },
    createdAt: { type: "string", dateTime: true },
  },
  validateEntity: (event) => {
    const references = [["orders", event.orderId, "заявка"]];
    if (event.tripId) references.push(["trips", event.tripId, "рейс"]);
    if (event.locationId) references.push(["locations", event.locationId, "пункт"]);
    requireReferences(references);
  },
});

export const { list, get, create, update, remove } = service;
