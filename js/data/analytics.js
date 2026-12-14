import { getMaintenanceStatus } from "../core/utils.js";

const DELIVERED = "Доставлена";
const CANCELLED = "Скасована";
const COMPLETED_TRIP = "Завершено";
const ACTIVE_TRIP_STATUSES = new Set(["Заплановано", "У дорозі"]);
const ORDER_STATUSES = [
  "Нова",
  "Підтверджена",
  "Призначена на рейс",
  "У дорозі",
  DELIVERED,
  CANCELLED,
];

function pad(value) {
  return String(value).padStart(2, "0");
}

export function localDateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TypeError("Дата має бути у форматі РРРР-ММ-ДД.");
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new TypeError("Вказано некоректну календарну дату.");
  }
  return date;
}

export function validateDateRange(startDate, endDate) {
  const start = parseDateOnly(startDate);
  const end = parseDateOnly(endDate);
  if (startDate > endDate) throw new RangeError("Початок періоду має бути не пізніше його завершення.");
  return { start, end };
}

function isInRange(value, startDate, endDate) {
  const key = localDateKey(value);
  return Boolean(key && key >= startDate && key <= endDate);
}

function deliveryDateFor(order, trackingEvents) {
  if (order.status !== DELIVERED) return null;
  const latestEvent = trackingEvents
    .filter((event) => event.orderId === order.id && event.status === DELIVERED)
    .sort((left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt))[0];
  return latestEvent?.occurredAt || order.updatedAt || order.createdAt || null;
}

function tripForOrder(orderId, trips, statuses) {
  return trips
    .filter((trip) => trip.orderIds.includes(orderId) && statuses.has(trip.status))
    .sort((left, right) => Date.parse(right.startAt) - Date.parse(left.startAt))[0] || null;
}

export function scheduledArrival(trip) {
  const start = Date.parse(trip?.startAt);
  const duration = Number(trip?.durationMinutes);
  if (!Number.isFinite(start) || !Number.isFinite(duration) || duration <= 0) return null;
  return new Date(start + duration * 60_000).toISOString();
}

function deliveryRecords(orders, trips, trackingEvents) {
  return orders
    .filter((order) => order.status === DELIVERED)
    .map((order) => {
      const deliveredAt = deliveryDateFor(order, trackingEvents);
      const trip = tripForOrder(order.id, trips, new Set([COMPLETED_TRIP]));
      const expectedAt = scheduledArrival(trip);
      const deliveredTime = Date.parse(deliveredAt);
      const expectedTime = Date.parse(expectedAt);
      return {
        order,
        deliveredAt,
        trip,
        onTime: Number.isFinite(deliveredTime) && Number.isFinite(expectedTime)
          ? deliveredTime <= expectedTime
          : null,
      };
    });
}

function inRangeDeliveries(orders, trips, trackingEvents, startDate, endDate) {
  return deliveryRecords(orders, trips, trackingEvents)
    .filter((record) => isInRange(record.deliveredAt, startDate, endDate));
}

function sumOrderCosts(records) {
  return records.reduce((total, record) => total + Number(record.order.cost || 0), 0);
}

function percent(numerator, denominator) {
  return denominator ? Number((numerator / denominator * 100).toFixed(1)) : null;
}

export function calculateDashboardKpis({
  orders,
  trips,
  vehicles,
  trackingEvents,
  startDate,
  endDate,
  now = new Date(),
}) {
  validateDateRange(startDate, endDate);
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError("Поточний час має бути коректною датою.");
  }
  const today = localDateKey(now);
  const monthStart = `${today.slice(0, 7)}-01`;
  const selectedDeliveries = inRangeDeliveries(orders, trips, trackingEvents, startDate, endDate);
  const knownTimeliness = selectedDeliveries.filter((record) => record.onTime !== null);
  const operationalVehicles = vehicles.filter((vehicle) => vehicle.condition !== "maintenance");
  const activeTrips = trips.filter((trip) => ACTIVE_TRIP_STATUSES.has(trip.status));
  const activeTripByVehicle = new Map();
  for (const trip of activeTrips) {
    const current = activeTripByVehicle.get(trip.vehicleId);
    if (!current || (trip.status === "У дорозі" && current.status !== "У дорозі")) {
      activeTripByVehicle.set(trip.vehicleId, trip);
    }
  }
  const fleetLoad = operationalVehicles.reduce(
    (total, vehicle) => total + Number(activeTripByVehicle.get(vehicle.id)?.loadPercent || 0),
    0,
  );
  const inTransitOrders = orders.filter((order) => order.status === "У дорозі").length;
  const monthDeliveries = deliveryRecords(orders, trips, trackingEvents)
    .filter((record) => isInRange(record.deliveredAt, monthStart, today));

  return {
    ordersToday: orders.filter((order) => localDateKey(order.createdAt) === today).length,
    inTransitOrders,
    deliveredThisMonth: monthDeliveries.length,
    onTimePercent: percent(knownTimeliness.filter((record) => record.onTime).length, knownTimeliness.length),
    fleetLoadPercent: operationalVehicles.length
      ? Number((fleetLoad / operationalVehicles.length).toFixed(1))
      : null,
    revenue: sumOrderCosts(selectedDeliveries),
    deliveredInPeriod: selectedDeliveries.length,
  };
}

function weekStart(date) {
  const monday = new Date(date);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

function formatShortDate(date) {
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}`;
}

export function aggregateTimeSeries({
  orders,
  trips,
  trackingEvents,
  startDate,
  endDate,
  granularity = "day",
}) {
  const { start, end } = validateDateRange(startDate, endDate);
  if (!["day", "week"].includes(granularity)) throw new TypeError("Підтримуються денні або тижневі групування.");

  const buckets = new Map();
  const cursor = granularity === "week" ? weekStart(start) : new Date(start);
  while (cursor <= end) {
    const bucketDate = new Date(cursor);
    const key = localDateKey(bucketDate);
    if (!buckets.has(key)) {
      const bucketEnd = new Date(bucketDate);
      bucketEnd.setDate(bucketEnd.getDate() + (granularity === "week" ? 6 : 0));
      const visibleStart = bucketDate < start ? start : bucketDate;
      const visibleEnd = bucketEnd > end ? end : bucketEnd;
      buckets.set(key, {
        key,
        label: granularity === "week"
          ? `${formatShortDate(visibleStart)}–${formatShortDate(visibleEnd)}`
          : formatShortDate(bucketDate),
        revenue: 0,
        transports: 0,
      });
    }
    cursor.setDate(cursor.getDate() + (granularity === "week" ? 7 : 1));
  }

  const bucketKeyFor = (value) => {
    const key = localDateKey(value);
    if (!key || key < startDate || key > endDate) return null;
    return granularity === "week" ? localDateKey(weekStart(parseDateOnly(key))) : key;
  };
  for (const record of inRangeDeliveries(orders, trips, trackingEvents, startDate, endDate)) {
    const bucket = buckets.get(bucketKeyFor(record.deliveredAt));
    if (bucket) bucket.revenue += Number(record.order.cost || 0);
  }
  for (const trip of trips) {
    if (trip.status !== COMPLETED_TRIP || !isInRange(trip.endAt, startDate, endDate)) continue;
    const bucket = buckets.get(bucketKeyFor(trip.endAt));
    if (bucket) bucket.transports += 1;
  }
  return [...buckets.values()].map((bucket) => ({
    ...bucket,
    revenue: Number(bucket.revenue.toFixed(2)),
  }));
}

function reportPeriodSummary({ orders, trips, trackingEvents, startDate, endDate }) {
  const deliveries = inRangeDeliveries(orders, trips, trackingEvents, startDate, endDate);
  const knownTimeliness = deliveries.filter((record) => record.onTime !== null);
  return [[
    orders.filter((order) => isInRange(order.createdAt, startDate, endDate)).length,
    deliveries.length,
    trips.filter((trip) => trip.status === COMPLETED_TRIP && isInRange(trip.endAt, startDate, endDate)).length,
    Number(sumOrderCosts(deliveries).toFixed(2)),
    percent(knownTimeliness.filter((record) => record.onTime).length, knownTimeliness.length),
  ]];
}

function clientReport({ orders, clients, trips, trackingEvents, startDate, endDate }) {
  const delivered = inRangeDeliveries(orders, trips, trackingEvents, startDate, endDate);
  return clients.map((client) => {
    const created = orders.filter((order) => order.clientId === client.id
      && isInRange(order.createdAt, startDate, endDate));
    const clientDeliveries = delivered.filter((record) => record.order.clientId === client.id);
    return [
      client.name,
      created.length,
      clientDeliveries.length,
      Number(sumOrderCosts(clientDeliveries).toFixed(2)),
    ];
  }).filter((row) => row[1] > 0 || row[2] > 0)
    .sort((left, right) => right[3] - left[3] || left[0].localeCompare(right[0], "uk"));
}

function resourceReport({ trips, orders, clients, vehicles, drivers, trackingEvents, startDate, endDate }, kind) {
  const records = kind === "vehicle" ? vehicles : drivers;
  const tripDate = (trip) => trip.startAt;
  return records.map((resource) => {
    const resourceTrips = trips.filter((trip) => (
      trip[kind === "vehicle" ? "vehicleId" : "driverId"] === resource.id
      && trip.status !== CANCELLED
      && isInRange(tripDate(trip), startDate, endDate)
    ));
    const assignedOrderIds = new Set(resourceTrips.flatMap((trip) => trip.orderIds));
    const delivered = inRangeDeliveries(orders, trips, trackingEvents, startDate, endDate)
      .filter((record) => assignedOrderIds.has(record.order.id));
    const label = kind === "vehicle" ? `${resource.plate} — ${resource.make}` : resource.name;
    return [
      label,
      resourceTrips.length,
      Number(resourceTrips.reduce((sum, trip) => sum + trip.routeDistanceKm, 0).toFixed(2)),
      Number(resourceTrips.reduce((sum, trip) => sum + trip.fuelConsumptionL, 0).toFixed(2)),
      Number(sumOrderCosts(delivered).toFixed(2)),
    ];
  }).filter((row) => row[1] > 0)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], "uk"));
}

function overdueReport({ orders, trips, trackingEvents, now = new Date() }) {
  const nowTime = now.getTime();
  return orders.flatMap((order) => {
    if (order.status === DELIVERED || order.status === CANCELLED) {
      if (order.status !== DELIVERED) return [];
      const trip = tripForOrder(order.id, trips, new Set([COMPLETED_TRIP]));
      const dueAt = scheduledArrival(trip);
      const deliveredAt = deliveryDateFor(order, trackingEvents);
      if (!dueAt || !deliveredAt || Date.parse(deliveredAt) <= Date.parse(dueAt)) return [];
      return [[order.number, order.status, dueAt, deliveredAt, Math.ceil((Date.parse(deliveredAt) - Date.parse(dueAt)) / 86_400_000)]];
    }
    const trip = tripForOrder(order.id, trips, ACTIVE_TRIP_STATUSES);
    const dueAt = scheduledArrival(trip);
    if (!dueAt || Date.parse(dueAt) >= nowTime) return [];
    return [[order.number, order.status, dueAt, "", Math.ceil((nowTime - Date.parse(dueAt)) / 86_400_000)]];
  }).sort((left, right) => Date.parse(left[2]) - Date.parse(right[2]));
}

function maintenanceReport({ vehicles, now = new Date() }) {
  return vehicles.flatMap((vehicle) => {
    const status = getMaintenanceStatus(vehicle.nextMaintenance, now);
    if (status === "scheduled") return [];
    const daysUntil = Math.ceil(
      (Date.parse(`${vehicle.nextMaintenance}T00:00:00.000Z`)
        - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / 86_400_000,
    );
    return [[
      vehicle.plate,
      vehicle.make,
      vehicle.nextMaintenance,
      status === "overdue" ? "Прострочене ТО" : "ТО скоро",
      daysUntil,
    ]];
  }).sort((left, right) => left[4] - right[4]);
}

export function buildReport(reportType, input) {
  const { startDate, endDate } = input;
  if (reportType === "overdue") {
    return {
      title: "Прострочені доставки (поточний стан)",
      headers: ["Номер заявки", "Статус", "Очікувана дата", "Фактична дата", "Запізнення, днів"],
      rows: overdueReport(input),
      emptyMessage: "Прострочених доставок немає.",
    };
  }
  if (reportType === "maintenance") {
    return {
      title: "Транспорт із наближенням або простроченням ТО",
      headers: ["Держномер", "Марка", "Наступне ТО", "Стан", "Днів до/після ТО"],
      rows: maintenanceReport(input),
      emptyMessage: "Автомобілів із наближенням або простроченням ТО немає.",
    };
  }

  validateDateRange(startDate, endDate);
  const reports = {
    period: {
      title: "Зведення за період",
      headers: ["Нові заявки", "Доставлено", "Завершені рейси", "Дохід, грн", "Вчасність, %"],
      rows: reportPeriodSummary(input),
      emptyMessage: "Немає даних за вибраний період.",
    },
    clients: {
      title: "Звіт за клієнтами",
      headers: ["Клієнт", "Нові заявки", "Доставлено", "Дохід, грн"],
      rows: clientReport(input),
      emptyMessage: "За період немає заявок клієнтів.",
    },
    vehicles: {
      title: "Звіт за автомобілями",
      headers: ["Автомобіль", "Рейсів", "Відстань, км", "Витрата пального, л", "Дохід, грн"],
      rows: resourceReport(input, "vehicle"),
      emptyMessage: "За період немає рейсів автомобілів.",
    },
    drivers: {
      title: "Звіт за водіями",
      headers: ["Водій", "Рейсів", "Відстань, км", "Витрата пального, л", "Дохід, грн"],
      rows: resourceReport(input, "driver"),
      emptyMessage: "За період немає рейсів водіїв.",
    },
  };
  const report = reports[reportType];
  if (!report) throw new RangeError("Невідомий тип звіту.");
  return report;
}

export function getStatusCounts(orders) {
  return ORDER_STATUSES.map((status) => ({
    status,
    count: orders.filter((order) => order.status === status).length,
  }));
}

export function getTopClients({ orders, clients, trips, trackingEvents, startDate, endDate }, limit = 5) {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError("Кількість клієнтів має бути додатним цілим числом.");
  const delivered = inRangeDeliveries(orders, trips, trackingEvents, startDate, endDate);
  const revenueByClient = new Map();
  for (const record of delivered) {
    revenueByClient.set(
      record.order.clientId,
      (revenueByClient.get(record.order.clientId) || 0) + Number(record.order.cost || 0),
    );
  }
  return clients.map((client) => ({
    name: client.name,
    revenue: Number((revenueByClient.get(client.id) || 0).toFixed(2)),
  }))
    .filter((item) => item.revenue > 0)
    .sort((left, right) => right.revenue - left.revenue || left.name.localeCompare(right.name, "uk"))
    .slice(0, limit);
}

export function getVehicleFuelData({ trips, vehicles, startDate, endDate }) {
  return vehicles.map((vehicle) => ({
    label: vehicle.plate,
    value: Number(trips
      .filter((trip) => trip.vehicleId === vehicle.id && trip.status !== CANCELLED && isInRange(trip.startAt, startDate, endDate))
      .reduce((sum, trip) => sum + trip.fuelConsumptionL, 0)
      .toFixed(2)),
  }))
    .filter((item) => item.value > 0)
    .sort((left, right) => right.value - left.value || left.label.localeCompare(right.label));
}

export function getVehicleLoadData({ trips, vehicles }) {
  const activeTrips = trips.filter((trip) => ACTIVE_TRIP_STATUSES.has(trip.status));
  const currentByVehicle = new Map();
  for (const trip of activeTrips) {
    const current = currentByVehicle.get(trip.vehicleId);
    if (!current || (trip.status === "У дорозі" && current.status !== "У дорозі")) {
      currentByVehicle.set(trip.vehicleId, trip);
    }
  }
  return vehicles.filter((vehicle) => vehicle.condition !== "maintenance").map((vehicle) => ({
    label: vehicle.plate,
    value: Number(currentByVehicle.get(vehicle.id)?.loadPercent || 0),
  })).sort((left, right) => right.value - left.value || left.label.localeCompare(right.label));
}
