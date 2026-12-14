import { haversineDistance } from "../core/utils.js";
import { calculatePrice } from "./pricing.js";
import { calculateTripMetrics, suggestStopOrder } from "./route-planning.js";

const cities = [
  ["Київ", 50.4501, 30.5234],
  ["Львів", 49.8397, 24.0297],
  ["Одеса", 46.4825, 30.7233],
  ["Харків", 49.9935, 36.2304],
  ["Дніпро", 48.4647, 35.0462],
  ["Запоріжжя", 47.8388, 35.1396],
  ["Вінниця", 49.2331, 28.4682],
  ["Полтава", 49.5883, 34.5514],
  ["Черкаси", 49.4444, 32.0598],
  ["Житомир", 50.2547, 28.6587],
  ["Рівне", 50.6199, 26.2516],
  ["Тернопіль", 49.5535, 25.5948],
  ["Івано-Франківськ", 48.9226, 24.7111],
  ["Ужгород", 48.6208, 22.2879],
  ["Миколаїв", 46.975, 31.9946],
];

const clientNames = [
  ["ТОВ «АгроСвіт»", "Олена Коваль"],
  ["ПП «Будматеріали Плюс»", "Андрій Мельник"],
  ["ТОВ «МедТранс Сервіс»", "Ірина Шевченко"],
  ["АТ «Електроніка-Захід»", "Олег Бондар"],
  ["ТОВ «ФрешМаркет»", "Наталія Кравець"],
  ["ПП «МеталПром»", "Віктор Ткаченко"],
  ["ТОВ «Текстиль Груп»", "Марія Поліщук"],
  ["ТОВ «Холод Логістик»", "Сергій Литвин"],
  ["ПП «Вікна України»", "Тетяна Савчук"],
  ["ТОВ «Зерноторг»", "Микола Романенко"],
  ["ТОВ «Побутова техніка»", "Юлія Мороз"],
  ["ПП «Пакування-Схід»", "Дмитро Кравченко"],
];

const driverNames = [
  "Олександр Петренко",
  "Богдан Іваненко",
  "Василь Мельничук",
  "Денис Коваленко",
  "Ігор Савченко",
  "Роман Шевчук",
  "Тарас Бойко",
  "Михайло Гриценко",
  "Павло Козак",
  "Юрій Данилюк",
];

const cargoTypes = ["standard", "fragile", "hazardous", "refrigerated"];
const orderStatuses = [
  "Нова",
  "Підтверджена",
  "Призначена на рейс",
  "У дорозі",
  "Доставлена",
  "Скасована",
];

function documentNumber(date, sequence) {
  const datePart = date.slice(0, 10).replaceAll("-", "");
  return `ЗЯВ-${datePart}-${String(sequence).padStart(4, "0")}`;
}

function uniqueSeedNumbers(dates, existingOrders) {
  const usedNumbers = new Set(existingOrders.map((order) => order.number));
  return dates.map((date) => {
    let sequence = 1;
    let number = documentNumber(date, sequence);
    while (usedNumbers.has(number)) {
      sequence += 1;
      number = documentNumber(date, sequence);
    }
    usedNumbers.add(number);
    return number;
  });
}

function dateForDay(month, day) {
  return `2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function createSeedData() {
  const clients = clientNames.map(([name, contactPerson], index) => ({
    id: `client-${String(index + 1).padStart(3, "0")}`,
    name,
    contactPerson,
    phone: `+380${String(670000000 + index * 1371).padStart(9, "0")}`,
    email: `contact${index + 1}@example.ua`,
    address: `Україна, ${cities[index % cities.length][0]}`,
    type: index === 2 || index === 6 ? "individual" : "company",
  }));

  const vehicles = [
    ["AA1001XT", "Mercedes-Benz", "van", 1.5, 10, 9.2],
    ["BC2002XM", "MAN", "box_truck", 5, 32, 18.5],
    ["KA3003AI", "DAF", "flatbed", 12, 48, 25.1],
    ["AX4004KB", "Volvo", "refrigerated", 8, 38, 22.4],
    ["AE5005OP", "Scania", "tanker", 18, 30, 29.8],
    ["BB6006CT", "Iveco", "container", 20, 65, 31.2],
    ["CE7007EM", "Renault Trucks", "semi_trailer", 22, 86, 33.6],
    ["HA8008IK", "Tatra", "dump_truck", 15, 20, 35.4],
    ["BI9009MC", "Isuzu", "box_truck", 7, 42, 19.7],
    ["BO1010PK", "Mercedes-Benz", "refrigerated", 10, 52, 23.3],
  ].map(([plate, make, type, capacityTons, volumeM3, fuelConsumptionLPer100Km], index) => ({
    id: `vehicle-${String(index + 1).padStart(3, "0")}`,
    plate,
    make,
    type,
    capacityTons,
    volumeM3,
    fuelConsumptionLPer100Km,
    condition: index === 7 ? "maintenance" : "available",
    nextMaintenance: dateForDay(12, 20 + index),
  }));

  const drivers = driverNames.map((name, index) => ({
    id: `driver-${String(index + 1).padStart(3, "0")}`,
    name,
    licenseNumber: `UA-${String(100000 + index * 7919)}`,
    licenseCategories: [["C"], ["C", "CE"], ["C1E"], ["C", "C1E"]][index % 4],
    status: "available",
    phone: `+380${String(500000000 + index * 2467).padStart(9, "0")}`,
  }));

  const locations = cities.map(([city, latitude, longitude], index) => ({
    id: `location-${String(index + 1).padStart(3, "0")}`,
    name: `${city} ${index % 3 === 0 ? "логістичний склад" : "термінал"}`,
    city,
    type: index % 3 === 0 ? "warehouse" : "terminal",
    address: `вул. Логістична, ${index + 1}`,
    latitude,
    longitude,
  }));

  const tariffs = [
    { id: "tariff-standard", cargoType: "standard", pricePerKm: 28, pricePerTon: 110, surchargeMultiplier: 1, minimumCost: 500 },
    { id: "tariff-fragile", cargoType: "fragile", pricePerKm: 32, pricePerTon: 125, surchargeMultiplier: 1.2, minimumCost: 600 },
    { id: "tariff-hazardous", cargoType: "hazardous", pricePerKm: 42, pricePerTon: 160, surchargeMultiplier: 1.5, minimumCost: 900 },
    { id: "tariff-refrigerated", cargoType: "refrigerated", pricePerKm: 38, pricePerTon: 145, surchargeMultiplier: 1.35, minimumCost: 800 },
  ];

  const orders = Array.from({ length: 30 }, (_, index) => {
    const date = dateForDay(11, index + 1);
    const cargoType = cargoTypes[index % cargoTypes.length];
    const origin = locations[index % locations.length];
    const destination = locations[(index + 4) % locations.length];
    const weightTons = Number((1.2 + (index % 12) * 0.65).toFixed(2));
    const distanceKm = Number(haversineDistance(origin, destination).toFixed(2));
    const tariff = tariffs[index % tariffs.length];
    return {
      id: `order-${String(index + 1).padStart(3, "0")}`,
      number: documentNumber(date, 1),
      clientId: clients[index % clients.length].id,
      cargo: ["Палетований товар", "Будівельні матеріали", "Харчова продукція", "Обладнання"][index % 4],
      cargoType,
      originId: origin.id,
      destinationId: destination.id,
      loadingDate: index === 14 ? "2026-12-20" : date,
      weightTons,
      volumeM3: Number((4 + (index % 10) * 2.4).toFixed(1)),
      packageCount: index % 12 + 1,
      specialConditions: index % 5 === 0 ? "Не кантовати" : "",
      distanceKm,
      cost: calculatePrice({ distanceKm, weightTons, cargoType }, tariff).total,
      status: index === 0
        ? "У дорозі"
        : index < 14
        ? "Доставлена"
        : index === 14
          ? "Призначена на рейс"
          : ["Призначена на рейс", "У дорозі"].includes(orderStatuses[index % orderStatuses.length])
            ? "Підтверджена"
            : orderStatuses[index % orderStatuses.length],
      createdAt: `${date}T08:00:00.000Z`,
    };
  });

  const settings = [{
    id: "system",
    averageSpeedKmh: 65,
    fuelPricePerLiter: 60,
  }];
  const tripDates = Array.from({ length: 15 }, (_, index) => (
    index === 0
      ? "2026-12-20"
      : index === 1
        ? new Date().toISOString().slice(0, 10)
        : dateForDay(11, index)
  ));
  const tripNumbers = uniqueSeedNumbers(tripDates, orders);
  const trips = Array.from({ length: 15 }, (_, index) => {
    const planned = index === 0;
    const inTransit = index === 1;
    const order = orders[planned ? 14 : index - 1];
    const vehicle = planned
      ? vehicles[1]
      : vehicles.find((candidate) => candidate.capacityTons >= order.weightTons && candidate.volumeM3 >= order.volumeM3);
    const driver = drivers[planned ? 1 : (index + 1) % drivers.length];
    const date = tripDates[index];
    const orderIds = [order.id];
    const stops = suggestStopOrder(orderIds, orders, locations);
    const metrics = calculateTripMetrics({
      stops,
      orderIds,
      orderRecords: orders,
      locationRecords: locations,
      vehicle,
      settings: settings[0],
    });
    const startAt = inTransit
      ? new Date(Date.now() - metrics.durationMinutes * 60_000 * 0.35).toISOString()
      : `${date}T08:00:00.000Z`;
    return {
      id: `trip-${String(index + 1).padStart(3, "0")}`,
      number: tripNumbers[index],
      vehicleId: vehicle.id,
      driverId: driver.id,
      orderIds,
      stops,
      completedStops: planned ? [] : inTransit ? [stops[0]] : [...stops],
      startAt,
      endAt: new Date(Date.parse(startAt) + metrics.durationMinutes * 60_000).toISOString(),
      ...metrics,
      simulatedProgressPercent: 0,
      status: planned ? "Заплановано" : inTransit ? "У дорозі" : "Завершено",
    };
  });
  const activeTrip = trips.find((trip) => trip.status === "У дорозі");
  if (activeTrip) {
    vehicles.find((vehicle) => vehicle.id === activeTrip.vehicleId).condition = "in_transit";
    drivers.find((driver) => driver.id === activeTrip.driverId).status = "on_trip";
  }

  const trackingEvents = orders.map((order, index) => ({
    id: `tracking-${String(index + 1).padStart(3, "0")}`,
    orderId: order.id,
    ...(index < 14 ? { tripId: trips[index + 1].id } : index === 14 ? { tripId: trips[0].id } : {}),
    locationId: order.status === "Доставлена" ? order.destinationId : order.originId,
    status: order.status,
    message: index === 0 ? `Рейс ${trips[1].number} вирушив; вантаж перебуває в дорозі.` : `Статус заявки оновлено: ${order.status.toLowerCase()}.`,
    occurredAt: index === 0 ? trips[1].startAt : order.createdAt,
  }));

  return {
    clients,
    vehicles,
    drivers,
    locations,
    tariffs,
    settings,
    orders,
    trips,
    trackingEvents,
    audit: [],
    users: [],
  };
}
