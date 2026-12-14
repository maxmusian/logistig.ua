import { haversineDistance } from "../core/utils.js";

function getById(records, id, label) {
  const record = records.find((item) => item.id === id);
  if (!record) throw new RangeError(`Не знайдено ${label} «${id}».`);
  return record;
}

export function suggestStopOrder(orderIds, orderRecords, locationRecords) {
  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    throw new TypeError("Для підбору маршруту потрібна принаймні одна заявка.");
  }
  const selectedOrders = orderIds.map((id) => getById(orderRecords, id, "заявку"));
  const pending = new Set(selectedOrders.map((order) => order.id));
  const onboard = new Set();
  const completed = new Set();
  const stops = [];
  let currentId = selectedOrders[0].originId;

  const processStop = (locationId) => {
    for (const order of selectedOrders) {
      if (pending.has(order.id) && order.originId === locationId) {
        pending.delete(order.id);
        onboard.add(order.id);
      }
    }
    for (const order of selectedOrders) {
      if (onboard.has(order.id) && order.destinationId === locationId) {
        onboard.delete(order.id);
        completed.add(order.id);
      }
    }
  };

  while (completed.size < selectedOrders.length) {
    getById(locationRecords, currentId, "пункт");
    stops.push(currentId);
    processStop(currentId);
    if (completed.size === selectedOrders.length) break;

    const candidateIds = new Set();
    for (const order of selectedOrders) {
      if (pending.has(order.id)) candidateIds.add(order.originId);
      if (onboard.has(order.id)) candidateIds.add(order.destinationId);
    }
    candidateIds.delete(currentId);
    if (candidateIds.size === 0) {
      throw new RangeError("Не вдалося побудувати маршрут із допустимим порядком завантаження й розвантаження.");
    }

    const current = getById(locationRecords, currentId, "пункт");
    currentId = [...candidateIds]
      .map((id) => {
        const location = getById(locationRecords, id, "пункт");
        return { id, distance: haversineDistance(current, location) };
      })
      .sort((left, right) => left.distance - right.distance || left.id.localeCompare(right.id))[0].id;
  }

  return stops;
}

export function calculateTripMetrics({ stops, orderIds, orderRecords, locationRecords, vehicle, settings }) {
  if (!Array.isArray(stops) || stops.length < 2) {
    throw new TypeError("Маршрут рейсу має містити щонайменше дві зупинки.");
  }
  const selectedOrders = orderIds.map((id) => getById(orderRecords, id, "заявку"));
  const routeLocations = stops.map((id) => getById(locationRecords, id, "пункт"));
  if (!vehicle || typeof vehicle.capacityTons !== "number" || typeof vehicle.volumeM3 !== "number") {
    throw new TypeError("Для розрахунку потрібні характеристики автомобіля.");
  }
  if (!settings || settings.averageSpeedKmh <= 0 || settings.fuelPricePerLiter < 0) {
    throw new TypeError("Налаштування швидкості та ціни пального некоректні.");
  }

  const preciseDistance = routeLocations.slice(1).reduce(
    (total, location, index) => total + haversineDistance(routeLocations[index], location),
    0,
  );
  const routeDistanceKm = Number(preciseDistance.toFixed(2));
  const totalWeightTons = Number(selectedOrders.reduce((total, order) => total + order.weightTons, 0).toFixed(2));
  const totalVolumeM3 = Number(selectedOrders.reduce((total, order) => total + order.volumeM3, 0).toFixed(2));
  const weightUtilizationPercent = Number((totalWeightTons / vehicle.capacityTons * 100).toFixed(1));
  const volumeUtilizationPercent = Number((totalVolumeM3 / vehicle.volumeM3 * 100).toFixed(1));
  const fuelConsumptionL = Number((routeDistanceKm * vehicle.fuelConsumptionLPer100Km / 100).toFixed(2));
  const fuelCost = Number((fuelConsumptionL * settings.fuelPricePerLiter).toFixed(2));
  const durationMinutes = Math.ceil(routeDistanceKm / settings.averageSpeedKmh * 60);

  return {
    routeDistanceKm,
    totalWeightTons,
    totalVolumeM3,
    weightUtilizationPercent,
    volumeUtilizationPercent,
    loadPercent: Math.max(weightUtilizationPercent, volumeUtilizationPercent),
    fuelConsumptionL,
    fuelPricePerLiter: settings.fuelPricePerLiter,
    fuelCost,
    averageSpeedKmh: settings.averageSpeedKmh,
    estimatedDurationHours: Number((durationMinutes / 60).toFixed(2)),
    durationMinutes,
  };
}
