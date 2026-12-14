import { get as storeGet, set as storeSet } from "../core/store.js";
import { requireRole, ROLES } from "../core/auth.js";

function createAuditId() {
  return `audit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function list() {
  return storeGet("audit", []);
}

export function get(id) {
  if (typeof id !== "string" || id.trim() === "") {
    throw new TypeError("Ідентифікатор події аудиту має бути непорожнім рядком.");
  }
  return list().find((event) => event.id === id) || null;
}

export function create(input) {
  requireRole([ROLES.admin]);
  if (
    input === null
    || typeof input !== "object"
    || typeof input.entity !== "string"
    || input.entity.trim() === ""
    || typeof input.entityId !== "string"
    || input.entityId.trim() === ""
    || !["create", "update", "remove"].includes(input.action)
  ) {
    throw new TypeError("Подія аудиту має містити сутність, її ID та коректну дію.");
  }
  return recordAudit(input);
}

export function update() {
  throw new TypeError("Події аудиту є незмінюваними.");
}

export function remove() {
  throw new TypeError("Події аудиту є незмінюваними.");
}

export function recordAudit({ entity, entityId, action, before, after }) {
  const event = {
    id: createAuditId(),
    entity,
    entityId,
    action,
    at: new Date().toISOString(),
    ...(before ? { before } : {}),
    ...(after ? { after } : {}),
  };
  storeSet("audit", [...list(), event]);
  return event;
}
