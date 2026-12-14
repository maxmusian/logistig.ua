import { get as storeGet, set as storeSet } from "../core/store.js";
import { requireRole, ROLES } from "../core/auth.js";
import { recordAudit } from "./audit.js";

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateField(name, value, rule) {
  if (value === undefined || value === null) {
    if (rule.required) {
      throw new ValidationError(`Поле «${name}» є обов'язковим.`);
    }
    return;
  }

  if (rule.type === "string") {
    if (typeof value !== "string") {
      throw new ValidationError(`Поле «${name}» має бути непорожнім рядком.`);
    }
    if (value.trim() === "") {
      if (!rule.required && rule.allowEmpty) return;
      throw new ValidationError(`Поле «${name}» має бути непорожнім рядком.`);
    }
    if (rule.minLength && value.trim().length < rule.minLength) {
      throw new ValidationError(`Поле «${name}» має містити щонайменше ${rule.minLength} символів.`);
    }
    if (rule.maxLength && value.length > rule.maxLength) {
      throw new ValidationError(`Поле «${name}» не може містити понад ${rule.maxLength} символів.`);
    }
    if (rule.pattern && !rule.pattern.test(value)) {
      throw new ValidationError(`Поле «${name}» має неправильний формат.`);
    }
    if (rule.documentNumber && !isValidDateOnly(`${value.slice(4, 8)}-${value.slice(8, 10)}-${value.slice(10, 12)}`)) {
      throw new ValidationError(`Поле «${name}» має містити коректну календарну дату.`);
    }
    if (rule.dateOnly && !isValidDateOnly(value)) {
      throw new ValidationError(`Поле «${name}» має містити коректну дату у форматі РРРР-ММ-ДД.`);
    }
    if (rule.dateTime && !isValidDateTime(value)) {
      throw new ValidationError(`Поле «${name}» має містити коректну дату й час.`);
    }
  } else if (rule.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new ValidationError(`Поле «${name}» має бути числом.`);
    }
    if (rule.min !== undefined && value < rule.min) {
      throw new ValidationError(`Поле «${name}» не може бути меншим за ${rule.min}.`);
    }
    if (rule.max !== undefined && value > rule.max) {
      throw new ValidationError(`Поле «${name}» не може перевищувати ${rule.max}.`);
    }
    if (rule.integer && !Number.isInteger(value)) {
      throw new ValidationError(`Поле «${name}» має бути цілим числом.`);
    }
  } else if (rule.type === "array") {
    if (!Array.isArray(value) || value.length < (rule.minItems || 0)) {
      throw new ValidationError(`Поле «${name}» має бути списком із щонайменше ${rule.minItems || 0} елементів.`);
    }
    if (rule.maxItems !== undefined && value.length > rule.maxItems) {
      throw new ValidationError(`Поле «${name}» не може містити понад ${rule.maxItems} елементів.`);
    }
    if (rule.itemType && value.some((item) => typeof item !== rule.itemType)) {
      throw new ValidationError(`Елементи поля «${name}» мають бути типу ${rule.itemType}.`);
    }
    if (rule.itemValues && value.some((item) => !rule.itemValues.includes(item))) {
      throw new ValidationError(`Поле «${name}» містить неприпустиму категорію.`);
    }
    if (rule.uniqueItems && new Set(value).size !== value.length) {
      throw new ValidationError(`Поле «${name}» не може містити повторів.`);
    }
  } else if (rule.type === "object") {
    if (!isPlainObject(value)) {
      throw new ValidationError(`Поле «${name}» має бути об'єктом.`);
    }
    if (rule.requiredKeys) {
      for (const key of rule.requiredKeys) {
        if (!Object.hasOwn(value, key)) {
          throw new ValidationError(`У полі «${name}» відсутнє значення «${key}».`);
        }
      }
    }
    if (rule.valueType === "number" && Object.values(value).some((item) => typeof item !== "number" || !Number.isFinite(item))) {
      throw new ValidationError(`Значення поля «${name}» мають бути числами.`);
    }
  } else if (rule.type === "boolean" && typeof value !== "boolean") {
    throw new ValidationError(`Поле «${name}» має бути логічним значенням.`);
  }

  if (rule.values && !rule.values.includes(value)) {
    throw new ValidationError(`Поле «${name}» містить неприпустиме значення.`);
  }
}

function isValidDateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isValidDateTime(value) {
  const pattern = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/;
  return pattern.test(value) && isValidDateOnly(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
}

function makeId(collection) {
  const randomPart = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${collection.slice(0, -1)}-${randomPart}`;
}

export function createDocumentNumber(records, date = new Date().toISOString()) {
  if (!isValidDateTime(date)) {
    throw new ValidationError("Дата для генерації номера має бути коректною датою й часом.");
  }
  const datePart = date.slice(0, 10).replaceAll("-", "");
  const prefix = "ЗЯВ";
  const pattern = new RegExp(`^${prefix}-${datePart}-(\\d{4})$`);
  const allDocuments = [...records, ...storeGet("orders", []), ...storeGet("trips", [])];
  const maxSequence = allDocuments.reduce((max, record) => {
    const match = pattern.exec(record.number || "");
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);

  if (maxSequence >= 9999) {
    throw new ValidationError("Для цієї дати вичерпано послідовність номерів.");
  }
  return `${prefix}-${datePart}-${String(maxSequence + 1).padStart(4, "0")}`;
}

export function createEntityService({
  collection,
  schema,
  uniqueFields = [],
  generateNumber = false,
  uniqueAcross = {},
  validateEntity = () => {},
  beforeRemove = () => {},
  permissions = {},
}) {
  const defaultPermissions = {
    create: [ROLES.dispatcher, ROLES.admin],
    update: [ROLES.dispatcher, ROLES.admin],
    remove: [ROLES.dispatcher, ROLES.admin],
  };

  function authorize(action, allowedRoles = permissions[action] || defaultPermissions[action]) {
    requireRole(allowedRoles);
  }

  function readAll() {
    const records = storeGet(collection, []);
    if (!Array.isArray(records)) {
      throw new ValidationError(`Сховище сутності «${collection}» має неправильний формат.`);
    }
    return records;
  }

  function validate(record, records, currentId = null) {
    if (!isPlainObject(record)) {
      throw new ValidationError("Дані сутності мають бути об'єктом.");
    }

    for (const key of Object.keys(record)) {
      if (!Object.hasOwn(schema, key)) {
        throw new ValidationError(`Невідоме поле «${key}».`);
      }
    }
    for (const [name, rule] of Object.entries(schema)) {
      validateField(name, record[name], rule);
    }

    if (records.some((item) => item.id === record.id && item.id !== currentId)) {
      throw new ValidationError("Ідентифікатор сутності має бути унікальним.");
    }

    for (const field of uniqueFields) {
      const value = record[field];
      if (value === undefined || value === null || value === "") {
        continue;
      }
      const normalized = typeof value === "string" ? value.trim().toLocaleLowerCase("uk") : value;
      const duplicate = records.some((item) => (
        item.id !== currentId
        && (typeof item[field] === "string" ? item[field].trim().toLocaleLowerCase("uk") : item[field]) === normalized
      ));
      if (duplicate) {
        throw new ValidationError(`Значення поля «${field}» має бути унікальним.`);
      }
      const otherCollection = uniqueAcross[field];
      if (otherCollection && storeGet(otherCollection, []).some((item) => item[field] === value)) {
        throw new ValidationError(`Значення поля «${field}» має бути унікальним між сутностями.`);
      }
    }

    validateEntity(record, records, currentId);
  }

  function list() {
    return readAll();
  }

  function get(id) {
    if (typeof id !== "string" || id.trim() === "") {
      throw new TypeError("Ідентифікатор для пошуку має бути непорожнім рядком.");
    }
    return readAll().find((record) => record.id === id || record.number === id) || null;
  }

  function create(input) {
    authorize("create");
    if (!isPlainObject(input)) {
      throw new ValidationError("Дані для створення мають бути об'єктом.");
    }
    const records = readAll();
    const createdAt = input.createdAt || new Date().toISOString();
    const defaults = {
      id: makeId(collection),
      ...(schema.createdAt ? { createdAt } : {}),
      ...(generateNumber ? { number: createDocumentNumber(records, createdAt) } : {}),
    };
    const record = { ...defaults, ...input };
    validate(record, records);
    storeSet(collection, [...records, record]);
    recordAudit({ entity: collection, entityId: record.id, action: "create", after: record });
    return record;
  }

  function updateRecord(id, changes) {
    if (typeof id !== "string" || id.trim() === "" || !isPlainObject(changes)) {
      throw new ValidationError("Для оновлення потрібні ідентифікатор і об'єкт змін.");
    }
    const records = readAll();
    const index = records.findIndex((record) => record.id === id);
    if (index === -1) {
      return null;
    }
    if (Object.hasOwn(changes, "id") && changes.id !== id) {
      throw new ValidationError("Ідентифікатор сутності не можна змінювати.");
    }

    const before = records[index];
    const updated = { ...before, ...changes, id };
    validate(updated, records, id);
    const nextRecords = [...records];
    nextRecords[index] = updated;
    storeSet(collection, nextRecords);
    recordAudit({ entity: collection, entityId: id, action: "update", before, after: updated });
    return updated;
  }

  function update(id, changes) {
    authorize("update");
    return updateRecord(id, changes);
  }

  function updateWorkflow(id, changes, allowedRoles) {
    authorize("update", allowedRoles);
    return updateRecord(id, changes);
  }

  function removeRecord(id) {
    if (typeof id !== "string" || id.trim() === "") {
      throw new TypeError("Ідентифікатор для видалення має бути непорожнім рядком.");
    }
    const records = readAll();
    const record = records.find((item) => item.id === id);
    if (!record) {
      return null;
    }
    beforeRemove(record);
    storeSet(collection, records.filter((item) => item.id !== id));
    recordAudit({ entity: collection, entityId: id, action: "remove", before: record });
    return record;
  }

  function remove(id) {
    authorize("remove");
    return removeRecord(id);
  }

  function removeWorkflow(id, allowedRoles) {
    authorize("remove", allowedRoles);
    return removeRecord(id);
  }

  return Object.freeze({ list, get, create, update, updateWorkflow, remove, removeWorkflow });
}

export function requireReferences(references) {
  for (const [collection, id, label] of references) {
    if (!storeGet(collection, []).some((record) => record.id === id)) {
      throw new ValidationError(`Не знайдено пов'язаний запис «${label}».`);
    }
  }
}

export function requireUnused(collection, predicate, message) {
  if (storeGet(collection, []).some(predicate)) {
    throw new ValidationError(message);
  }
}
