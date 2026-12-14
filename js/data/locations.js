import { createEntityService, requireUnused } from "./entity-service.js";
import { haversineDistance } from "../core/utils.js";

const service = createEntityService({
  collection: "locations",
  schema: {
    id: { type: "string", required: true },
    name: { type: "string", required: true, maxLength: 120 },
    city: { type: "string", required: true, maxLength: 80 },
    type: { type: "string", required: true, values: ["warehouse", "terminal"] },
    address: { type: "string", required: true, maxLength: 200 },
    latitude: { type: "number", required: true, min: -90, max: 90 },
    longitude: { type: "number", required: true, min: -180, max: 180 },
    createdAt: { type: "string", dateTime: true },
  },
  beforeRemove: (location) => requireUnused(
    "orders",
    (order) => order.originId === location.id || order.destinationId === location.id,
    "Пункт не можна видалити, доки він використовується у заявці.",
  ) || requireUnused(
    "trips",
    (trip) => trip.stops.includes(location.id),
    "Пункт не можна видалити, доки він використовується в маршруті рейсу.",
  ) || requireUnused(
    "trackingEvents",
    (event) => event.locationId === location.id,
    "Пункт не можна видалити, доки він згадується у події відстеження.",
  ),
});

export const { list, get, create, update, remove } = service;

export function distanceBetween(originId, destinationId) {
  const origin = getLocation(originId);
  const destination = getLocation(destinationId);
  return haversineDistance(origin, destination);
}

function getLocation(id) {
  const location = get(id);
  if (!location) {
    throw new RangeError(`Пункт маршруту «${id}» не знайдено.`);
  }
  return location;
}
