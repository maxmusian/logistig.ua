import { get as storeGet, set as storeSet } from "./store.js";
import { recordAudit } from "../data/audit.js";

export const ROLES = Object.freeze({
  guest: "guest",
  dispatcher: "dispatcher",
  driver: "driver",
  admin: "admin",
});

export const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
export const LOCKOUT_MS = 60 * 1000;
export const MAX_LOGIN_ATTEMPTS = 5;
export const PBKDF2_ITERATIONS = 210_000;

const SESSION_KEY = "logistig.auth.session";
const ATTEMPTS_KEY = "logistig.auth.login-attempts";
const PASSWORD_MIN_LENGTH = 12;
const MAX_PBKDF2_ITERATIONS = 1_000_000;
const listeners = new Set();

export class AuthError extends Error {
  constructor(message) {
    super(message);
    this.name = "AuthError";
  }
}

function emit(event) {
  for (const listener of listeners) listener(event);
}

export function subscribeToAuth(listener) {
  if (typeof listener !== "function") {
    throw new TypeError("Обробник авторизації має бути функцією.");
  }
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function users() {
  const records = storeGet("users", []);
  if (!Array.isArray(records)) throw new AuthError("Сховище облікових записів пошкоджене.");
  return records;
}

function safeAccount(account) {
  return {
    id: account.id,
    username: account.username,
    role: account.role,
    enabled: account.enabled,
    driverId: account.driverId || null,
    createdAt: account.createdAt,
  };
}

export function listAccounts() {
  return users().map(safeAccount);
}

export function hasAccounts() {
  return users().length > 0;
}

function accountById(id) {
  return users().find((account) => account.id === id) || null;
}

function normalizeUsername(value) {
  if (typeof value !== "string") throw new AuthError("Вкажіть ім'я користувача.");
  const username = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) {
    throw new AuthError("Логін має містити 3–32 латинські літери, цифри, крапку, дефіс або підкреслення.");
  }
  return username;
}

function validatePassword(password) {
  if (typeof password !== "string" || password.length < PASSWORD_MIN_LENGTH) {
    throw new AuthError(`Пароль має містити щонайменше ${PASSWORD_MIN_LENGTH} символів.`);
  }
}

function bytesToHex(bytes) {
  return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(value) {
  if (typeof value !== "string" || !/^(?:[a-f0-9]{2})+$/i.test(value)) {
    throw new AuthError("Дані пароля пошкоджені.");
  }
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

export function constantTimeEqual(left, right) {
  if (!(left instanceof Uint8Array) || !(right instanceof Uint8Array)) {
    throw new TypeError("Порівнюються лише масиви байтів.");
  }
  const length = Math.max(left.length, right.length);
  let difference = left.length ^ right.length;
  for (let index = 0; index < length; index += 1) {
    difference |= (left[index] || 0) ^ (right[index] || 0);
  }
  return difference === 0;
}

async function derivePasswordHash(password, salt, iterations = PBKDF2_ITERATIONS) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder === "undefined") {
    throw new AuthError("Web Crypto недоступний. Відкрийте сайт через HTTPS або Live Server.");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const result = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return new Uint8Array(result);
}

async function passwordFields(password) {
  validatePassword(password);
  if (!globalThis.crypto?.getRandomValues) {
    throw new AuthError("Генератор безпечних випадкових значень недоступний.");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePasswordHash(password, salt);
  return {
    passwordSalt: bytesToHex(salt),
    passwordHash: bytesToHex(hash),
    passwordIterations: PBKDF2_ITERATIONS,
  };
}

async function verifyPassword(password, account) {
  let salt;
  let expected;
  try {
    salt = hexToBytes(account.passwordSalt);
    expected = hexToBytes(account.passwordHash);
  } catch (error) {
    if (error instanceof AuthError) return false;
    throw error;
  }
  if (salt.length !== 16 || expected.length !== 32) return false;
  const iterations = Number(account.passwordIterations);
  if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > MAX_PBKDF2_ITERATIONS) return false;
  const actual = await derivePasswordHash(password, salt, iterations);
  return constantTimeEqual(actual, expected);
}

function makeAccountId() {
  return `user-${crypto.randomUUID()}`;
}

function getDrivers() {
  const records = storeGet("drivers", []);
  if (!Array.isArray(records)) throw new AuthError("Довідник водіїв пошкоджений.");
  return records;
}

function saveAccount(account, action) {
  const records = users();
  const index = records.findIndex((item) => item.id === account.id);
  const next = index === -1
    ? [...records, account]
    : records.map((item) => (item.id === account.id ? account : item));
  storeSet("users", next);
  recordAudit({
    entity: "users",
    entityId: account.id,
    action,
    after: safeAccount(account),
  });
  return safeAccount(account);
}

async function buildAccount(username, role, password, driverId = null) {
  const normalized = normalizeUsername(username);
  if (!Object.values(ROLES).includes(role) || role === ROLES.guest) {
    throw new AuthError("Виберіть коректну роль облікового запису.");
  }
  const fields = await passwordFields(password);
  return {
    id: makeAccountId(),
    username: normalized,
    role,
    enabled: true,
    ...(role === ROLES.driver ? { driverId } : {}),
    createdAt: new Date().toISOString(),
    authVersion: 1,
    ...fields,
  };
}

function ensureUniqueUsername(username, exceptId = null) {
  if (users().some((account) => account.id !== exceptId && account.username === username)) {
    throw new AuthError("Обліковий запис із таким логіном уже існує.");
  }
}

export async function setupAdministrator(username, password) {
  if (hasAccounts()) throw new AuthError("Початкове налаштування вже виконано.");
  const account = await buildAccount(username, ROLES.admin, password);
  ensureUniqueUsername(account.username);
  return saveAccount(account, "create");
}

export function getSession() {
  const raw = sessionStorage.getItem(SESSION_KEY);
  if (!raw) return null;

  let stored;
  try {
    stored = JSON.parse(raw);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    sessionStorage.removeItem(SESSION_KEY);
    emit("session-ended");
    return null;
  }
  const validTimes = stored
    && Number.isFinite(stored.lastActivity)
    && Number.isFinite(stored.issuedAt);
  if (!validTimes || Date.now() - stored.lastActivity >= SESSION_TIMEOUT_MS) {
    sessionStorage.removeItem(SESSION_KEY);
    emit("session-expired");
    return null;
  }

  const account = accountById(stored.userId);
  if (!account || !account.enabled || account.authVersion !== stored.authVersion) {
    sessionStorage.removeItem(SESSION_KEY);
    emit("session-ended");
    return null;
  }
  return {
    userId: account.id,
    username: account.username,
    role: account.role,
    driverId: account.driverId || null,
    issuedAt: stored.issuedAt,
    lastActivity: stored.lastActivity,
  };
}

export function getRole() {
  return getSession()?.role || ROLES.guest;
}

export function requireRole(allowedRoles = [ROLES.admin]) {
  if (!Array.isArray(allowedRoles) || allowedRoles.length === 0) {
    throw new TypeError("Для перевірки доступу потрібно вказати дозволені ролі.");
  }
  const session = getSession();
  const role = session?.role || ROLES.guest;
  if (!allowedRoles.includes(role)) {
    throw new AuthError("Доступ заборонено для вашої ролі.");
  }
  return session || { role: ROLES.guest, userId: null, driverId: null };
}

function attemptState() {
  const raw = localStorage.getItem(ATTEMPTS_KEY);
  if (!raw) return { count: 0, blockedUntil: 0 };
  let state;
  try {
    state = JSON.parse(raw);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    localStorage.removeItem(ATTEMPTS_KEY);
    throw new AuthError("Стан блокування входу пошкоджений. Оновіть сторінку та спробуйте ще раз.");
  }
  if (!Number.isInteger(state.count) || state.count < 0
    || !Number.isFinite(state.blockedUntil) || state.blockedUntil < 0) {
    localStorage.removeItem(ATTEMPTS_KEY);
    throw new AuthError("Стан блокування входу пошкоджений. Оновіть сторінку та спробуйте ще раз.");
  }
  if (state.blockedUntil && Date.now() >= state.blockedUntil) {
    localStorage.removeItem(ATTEMPTS_KEY);
    return { count: 0, blockedUntil: 0 };
  }
  return state;
}

function lockMessage(remainingMs) {
  const seconds = Math.max(1, Math.ceil(remainingMs / 1000));
  return `Вхід тимчасово заблоковано. Спробуйте через ${seconds} с.`;
}

function startSession(account) {
  const now = Date.now();
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({
    userId: account.id,
    issuedAt: now,
    lastActivity: now,
    authVersion: account.authVersion,
  }));
  emit("login");
}

export async function login(username, password) {
  const state = attemptState();
  if (state.blockedUntil > Date.now()) {
    throw new AuthError(lockMessage(state.blockedUntil - Date.now()));
  }

  const normalized = typeof username === "string" ? username.trim().toLowerCase() : "";
  const account = users().find((item) => item.username === normalized) || null;
  const candidate = account || {
    passwordSalt: "00112233445566778899aabbccddeeff",
    passwordHash: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
    passwordIterations: PBKDF2_ITERATIONS,
  };
  const validPassword = typeof password === "string"
    ? await verifyPassword(password, candidate)
    : false;

  if (!account || !account.enabled || !validPassword) {
    const count = state.count + 1;
    const blockedUntil = count >= MAX_LOGIN_ATTEMPTS ? Date.now() + LOCKOUT_MS : 0;
    localStorage.setItem(ATTEMPTS_KEY, JSON.stringify({
      count: blockedUntil ? 0 : count,
      blockedUntil,
    }));
    if (blockedUntil) throw new AuthError(lockMessage(LOCKOUT_MS));
    throw new AuthError("Неправильний логін або пароль.");
  }

  localStorage.removeItem(ATTEMPTS_KEY);
  startSession(account);
  return getSession();
}

export function logout() {
  const session = getSession();
  sessionStorage.removeItem(SESSION_KEY);
  if (session) emit("logout");
}

export function touchSession() {
  const session = getSession();
  if (!session) return false;
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({
    userId: session.userId,
    issuedAt: session.issuedAt,
    lastActivity: Date.now(),
    authVersion: accountById(session.userId)?.authVersion,
  }));
  return true;
}

export async function createAccount({ username, role, password, driverId = null }) {
  requireRole([ROLES.admin]);
  const account = await buildAccount(username, role, password, driverId);
  ensureUniqueUsername(account.username);

  if (role === ROLES.driver) {
    if (typeof driverId !== "string" || !getDrivers().some((driver) => driver.id === driverId)) {
      throw new AuthError("Оберіть водія з довідника.");
    }
    if (users().some((item) => item.role === ROLES.driver && item.driverId === driverId)) {
      throw new AuthError("Для цього водія вже створено обліковий запис.");
    }
  } else if (driverId) {
    throw new AuthError("Прив'язати запис довідника можна лише до ролі водія.");
  }
  return saveAccount(account, "create");
}

export function setAccountEnabled(id, enabled) {
  requireRole([ROLES.admin]);
  if (typeof enabled !== "boolean") throw new TypeError("Стан облікового запису має бути логічним.");
  const account = accountById(id);
  if (!account || account.role === ROLES.admin) {
    throw new AuthError("Обліковий запис не знайдено або ним не можна керувати.");
  }
  return saveAccount({
    ...account,
    enabled,
    ...(account.enabled !== enabled ? { authVersion: (account.authVersion || 1) + 1 } : {}),
  }, "update");
}

export async function resetAccountPassword(id, password) {
  requireRole([ROLES.admin]);
  const account = accountById(id);
  if (!account || account.role === ROLES.admin) {
    throw new AuthError("Обліковий запис не знайдено або його пароль не можна скинути.");
  }
  const fields = await passwordFields(password);
  return saveAccount({ ...account, ...fields, authVersion: (account.authVersion || 1) + 1 }, "update");
}

export function deleteAccount(id) {
  requireRole([ROLES.admin]);
  const account = accountById(id);
  if (!account || account.role === ROLES.admin) {
    throw new AuthError("Обліковий запис не знайдено або його не можна видалити.");
  }
  if (account.role === ROLES.driver) {
    const trips = storeGet("trips", []);
    const hasActiveTrip = trips.some((trip) => trip.driverId === account.driverId && trip.status === "У дорозі");
    if (hasActiveTrip) throw new AuthError("Не можна видалити водія з активним рейсом.");
  }
  storeSet("users", users().filter((item) => item.id !== id));
  recordAudit({ entity: "users", entityId: id, action: "remove", before: safeAccount(account) });
}

let activityHandlersInstalled = false;
let lastActivityWrite = 0;

export function startSessionMonitoring() {
  if (!activityHandlersInstalled && typeof window !== "undefined") {
    activityHandlersInstalled = true;
    const touchOnActivity = () => {
      if (Date.now() - lastActivityWrite < 30_000) return;
      lastActivityWrite = Date.now();
      touchSession();
    };
    for (const eventName of ["pointerdown", "keydown", "input", "scroll"]) {
      window.addEventListener(eventName, touchOnActivity, { passive: true });
    }
  }
  return window.setInterval(() => getSession(), 30_000);
}
