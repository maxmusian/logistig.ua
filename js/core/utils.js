function parseDateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TypeError("Дата має бути у форматі РРРР-ММ-ДД.");
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new TypeError("Вказано некоректну календарну дату.");
  }
  return parsed;
}

export function getMaintenanceStatus(nextMaintenance, today = new Date()) {
  const target = parseDateOnly(nextMaintenance);
  if (!(today instanceof Date) || !Number.isFinite(today.getTime())) {
    throw new TypeError("Поточна дата для перевірки має бути коректним об'єктом Date.");
  }

  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const daysUntil = Math.ceil((target.getTime() - todayUtc) / 86_400_000);
  if (daysUntil < 0) {
    return "overdue";
  }
  return daysUntil < 14 ? "soon" : "scheduled";
}

export function haversineDistance(origin, destination) {
  const coordinates = [origin?.latitude, origin?.longitude, destination?.latitude, destination?.longitude];
  if (coordinates.some((value) => typeof value !== "number" || !Number.isFinite(value))) {
    throw new TypeError("Для розрахунку відстані потрібні коректні координати двох пунктів.");
  }
  if (Math.abs(origin.latitude) > 90 || Math.abs(destination.latitude) > 90
    || Math.abs(origin.longitude) > 180 || Math.abs(destination.longitude) > 180) {
    throw new RangeError("Координати пунктів виходять за допустимі межі.");
  }

  const radians = (degrees) => degrees * Math.PI / 180;
  const latitudeDelta = radians(destination.latitude - origin.latitude);
  const longitudeDelta = radians(destination.longitude - origin.longitude);
  const startLatitude = radians(origin.latitude);
  const endLatitude = radians(destination.latitude);
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(startLatitude) * Math.cos(endLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}
