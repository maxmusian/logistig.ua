export const ROLES = Object.freeze({
  guest: "Гість",
  dispatcher: "Диспетчер",
  driver: "Водій",
  admin: "Адміністратор",
});

const ROLE_STORAGE_KEY = "logistig.role";
const listeners = new Set();

export function getRole() {
  const storedRole = localStorage.getItem(ROLE_STORAGE_KEY);
  return Object.hasOwn(ROLES, storedRole) ? storedRole : "guest";
}

export function setRole(role) {
  if (!Object.hasOwn(ROLES, role)) {
    throw new RangeError(`Невідома роль: ${role}`);
  }

  localStorage.setItem(ROLE_STORAGE_KEY, role);
  listeners.forEach((listener) => listener(role));
}

export function subscribeToRole(listener) {
  if (typeof listener !== "function") {
    throw new TypeError("Обробник зміни ролі має бути функцією.");
  }

  listeners.add(listener);
  return () => listeners.delete(listener);
}
