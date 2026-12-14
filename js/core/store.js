import { createSeedData } from "../data/seed.js";

export const SCHEMA_VERSION = 4;
export const STORE_KEYS = Object.freeze({
  data: "logistig.database",
  version: "logistig.schemaVersion",
});

const MAX_STORAGE_BYTES = 4 * 1024 * 1024;
const REQUIRED_COLLECTIONS = Object.keys(createSeedData());
let initialized = false;
let recoveryNotice = null;

export class StorageError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = "StorageError";
    if (cause) {
      this.cause = cause;
    }
  }
}

export class StorageQuotaError extends StorageError {
  constructor(message, cause) {
    super(message, cause);
    this.name = "StorageQuotaError";
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function validateKey(key) {
  if (typeof key !== "string" || key.trim() === "") {
    throw new TypeError("Ключ сховища має бути непорожнім рядком.");
  }
  if (["__proto__", "constructor", "prototype"].includes(key)) {
    throw new TypeError("Зарезервований ключ сховища використовувати не можна.");
  }
}

function isValidState(state) {
  if (state === null || typeof state !== "object" || Array.isArray(state)) {
    return false;
  }

  return REQUIRED_COLLECTIONS.every((key) => (
    Array.isArray(state[key])
    && state[key].every((record) => (
      record !== null
      && typeof record === "object"
      && !Array.isArray(record)
      && typeof record.id === "string"
      && record.id.trim() !== ""
    ))
    && new Set(state[key].map((record) => record.id)).size === state[key].length
  ));
}

function estimateStorageBytes(additionalKey, additionalValue) {
  // localStorage зазвичай зберігає UTF-16; підрахунок дає консервативну оцінку квоти.
  let total = 0;
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key !== additionalKey) {
      const value = localStorage.getItem(key) || "";
      total += (key.length + value.length) * 2;
    }
  }
  return total + (additionalKey.length + additionalValue.length) * 2;
}

function saveState(state) {
  let serialized;
  try {
    serialized = JSON.stringify(state);
  } catch (error) {
    throw new StorageError("Не вдалося серіалізувати дані для збереження.", error);
  }

  let estimatedBytes;
  try {
    estimatedBytes = estimateStorageBytes(STORE_KEYS.data, serialized);
  } catch (error) {
    throw new StorageError("Не вдалося перевірити доступну квоту localStorage.", error);
  }
  if (estimatedBytes > MAX_STORAGE_BYTES) {
    throw new StorageQuotaError("Перевищено безпечний ліміт сховища localStorage.");
  }

  try {
    localStorage.setItem(STORE_KEYS.data, serialized);
    localStorage.setItem(STORE_KEYS.version, String(SCHEMA_VERSION));
  } catch (error) {
    if (error && (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED")) {
      throw new StorageQuotaError("Недостатньо місця у localStorage.", error);
    }
    throw new StorageError("Не вдалося записати дані до localStorage.", error);
  }
}

export function restoreDemoData(reason = "manual-reset") {
  saveState(createSeedData());
  initialized = true;
  recoveryNotice = reason === "manual-reset" ? null : { reason, restoredAt: new Date().toISOString() };
  return true;
}

export function initializeStore() {
  let rawData;
  let rawVersion;
  try {
    rawData = localStorage.getItem(STORE_KEYS.data);
    rawVersion = localStorage.getItem(STORE_KEYS.version);
  } catch (error) {
    throw new StorageError("Не вдалося прочитати localStorage.", error);
  }

  if (rawData === null && rawVersion === null) {
    restoreDemoData("first-run");
    recoveryNotice = null;
    return false;
  }

  let state;
  try {
    state = JSON.parse(rawData);
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw new StorageError("Не вдалося розібрати дані зі сховища.", error);
    }
    restoreDemoData("invalid-json");
    return true;
  }

  const storedVersion = Number(rawVersion);
  if (storedVersion !== SCHEMA_VERSION || !isValidState(state)) {
    restoreDemoData(storedVersion !== SCHEMA_VERSION ? "schema-version" : "invalid-shape");
    return true;
  }

  initialized = true;
  recoveryNotice = null;
  return false;
}

function readState() {
  ensureInitialized();

  let state;
  let version;
  try {
    state = JSON.parse(localStorage.getItem(STORE_KEYS.data));
    version = localStorage.getItem(STORE_KEYS.version);
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw new StorageError("Не вдалося розібрати дані зі сховища.", error);
    }
    initializeStore();
    return JSON.parse(localStorage.getItem(STORE_KEYS.data));
  }

  if (Number(version) !== SCHEMA_VERSION || !isValidState(state)) {
    initializeStore();
    return JSON.parse(localStorage.getItem(STORE_KEYS.data));
  }
  return state;
}

export function getRecoveryNotice() {
  return recoveryNotice ? { ...recoveryNotice } : null;
}

export function get(key, fallback = null) {
  validateKey(key);
  const state = readState();
  const value = Object.hasOwn(state, key) ? state[key] : fallback;
  return value === undefined || value === null ? value : clone(value);
}

export function set(key, value) {
  validateKey(key);
  if (value === undefined) {
    throw new TypeError("Значення сховища не може бути undefined.");
  }
  const state = readState();
  state[key] = value;
  if (!isValidState(state)) {
    throw new TypeError("Значення сховища порушує структуру колекцій.");
  }
  saveState(state);
  initialized = true;
  return clone(value);
}

export function remove(key) {
  validateKey(key);
  if (REQUIRED_COLLECTIONS.includes(key)) {
    throw new TypeError("Колекцію даних не можна видалити; для очищення збережіть порожній список.");
  }
  const state = readState();
  const existed = Object.hasOwn(state, key);
  delete state[key];
  saveState(state);
  initialized = true;
  return existed;
}

function ensureInitialized() {
  if (!initialized) {
    initializeStore();
  }
}

initializeStore();
