import { haversineDistance } from "../core/utils.js";

function clampPercent(value) {
  return Math.min(100, Math.max(0, value));
}

export function getTripProgress(trip, now = Date.now()) {
  if (trip.status === "Завершено") return 100;
  const simulatedProgress = clampPercent(Number(trip.simulatedProgressPercent) || 0);
  if (trip.status !== "У дорозі") return simulatedProgress;

  const startTime = Date.parse(trip.startAt);
  const endTime = Date.parse(trip.endAt);
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) {
    return simulatedProgress;
  }
  const timeProgress = clampPercent((now - startTime) / (endTime - startTime) * 100);
  return Math.max(simulatedProgress, timeProgress);
}

export function getTripPosition(trip, locationRecords, now = Date.now()) {
  const stops = trip.stops.map((id) => locationRecords.find((location) => location.id === id));
  if (stops.length < 2 || stops.some((location) => !location)) return null;

  const segments = stops.slice(1).map((location, index) => ({
    from: stops[index],
    to: location,
    distance: haversineDistance(stops[index], location),
  }));
  const totalDistance = segments.reduce((total, segment) => total + segment.distance, 0);
  if (totalDistance <= 0) return null;

  let distanceToTravel = totalDistance * getTripProgress(trip, now) / 100;
  for (const [index, segment] of segments.entries()) {
    if (segment.distance === 0) {
      if (distanceToTravel === 0) {
        return {
          latitude: segment.from.latitude,
          longitude: segment.from.longitude,
          locationId: segment.from.id,
          legIndex: index,
          progressPercent: getTripProgress(trip, now),
        };
      }
      continue;
    }
    if (distanceToTravel <= segment.distance || index === segments.length - 1) {
      const fraction = Math.min(1, distanceToTravel / segment.distance);
      return {
        latitude: segment.from.latitude + (segment.to.latitude - segment.from.latitude) * fraction,
        longitude: segment.from.longitude + (segment.to.longitude - segment.from.longitude) * fraction,
        locationId: fraction < 0.5 ? segment.from.id : segment.to.id,
        legIndex: index,
        progressPercent: getTripProgress(trip, now),
      };
    }
    distanceToTravel -= segment.distance;
  }
  return null;
}

export function getEstimatedArrival(trip, now = Date.now()) {
  if (trip.status === "Заплановано") {
    const plannedArrival = Date.parse(trip.endAt);
    return Number.isFinite(plannedArrival) ? new Date(plannedArrival) : null;
  }
  if (trip.status !== "У дорозі") return null;

  const duration = Date.parse(trip.endAt) - Date.parse(trip.startAt);
  if (!Number.isFinite(duration) || duration <= 0) return null;
  const remaining = duration * (1 - getTripProgress(trip, now) / 100);
  return new Date(now + remaining);
}
