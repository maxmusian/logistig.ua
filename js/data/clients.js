import { createEntityService, requireUnused, ValidationError } from "./entity-service.js";
import { requireRole, ROLES } from "../core/auth.js";

const service = createEntityService({
  collection: "clients",
  permissions: {
    create: ["guest", "dispatcher", "admin"],
  },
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

const publicDraftIds = new Set();
export const { list, get, update, remove } = service;

export function create(input) {
  requireRole([ROLES.dispatcher, ROLES.admin]);
  return service.create(input);
}

export function createPublicDraft(input) {
  requireRole([ROLES.guest]);
  const client = service.create(input);
  publicDraftIds.add(client.id);
  return client;
}

export function removePublicDraft(id) {
  requireRole([ROLES.guest]);
  if (!publicDraftIds.has(id)) {
    throw new ValidationError("Гость може скасувати лише створення власної чернетки клієнта.");
  }
  const removedClient = service.removeWorkflow(id, [ROLES.guest]);
  publicDraftIds.delete(id);
  return removedClient;
}
