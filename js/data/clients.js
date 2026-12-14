import { createEntityService, requireUnused } from "./entity-service.js";

const service = createEntityService({
  collection: "clients",
  schema: {
    id: { type: "string", required: true },
    name: { type: "string", required: true, minLength: 2, maxLength: 120 },
    contactPerson: { type: "string", required: true, maxLength: 100 },
    phone: { type: "string", required: true, pattern: /^\+380\d{9}$/ },
    email: { type: "string", required: true, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
    address: { type: "string", required: true, maxLength: 200 },
    type: { type: "string", required: true, values: ["company", "individual"] },
    createdAt: { type: "string", dateTime: true },
  },
  uniqueFields: ["phone", "email"],
  beforeRemove: (client) => requireUnused(
    "orders",
    (order) => order.clientId === client.id,
    "Клієнта не можна видалити, доки з ним пов'язані заявки.",
  ),
});

export const { list, get, create, update, remove } = service;
