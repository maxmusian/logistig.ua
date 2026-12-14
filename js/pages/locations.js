import { mountCatalog } from "../core/catalog-page.js";
import * as locations from "../data/locations.js";
import * as tariffs from "../data/tariffs.js";

const locationTypes = [
  { value: "warehouse", label: "Склад" },
  { value: "terminal", label: "Термінал" },
];
const locationTypeLabels = Object.fromEntries(locationTypes.map(({ value, label }) => [value, label]));
const cargoTypes = [
  { value: "standard", label: "Звичайний" },
  { value: "fragile", label: "Крихкий" },
  { value: "hazardous", label: "Небезпечний" },
  { value: "refrigerated", label: "Рефрижератор" },
];
const cargoTypeLabels = Object.fromEntries(cargoTypes.map(({ value, label }) => [value, label]));

const locationCatalog = {
  title: "Пункти",
  headingLevel: "h2",
  singular: "пункт",
  description: "Склади й термінали з географічними координатами.",
  service: locations,
  searchFields: ["name", "city", "address"],
  recordLabel: (record) => `${record.name}, ${record.city}`,
  filters: [
    { key: "type", label: "Тип пункту", options: locationTypes },
    {
      key: "city",
      label: "Місто",
      options: () => [...new Set(locations.list().map((location) => location.city))]
        .sort((left, right) => left.localeCompare(right, "uk"))
        .map((city) => ({ value: city, label: city })),
    },
  ],
  columns: [
    { key: "name", label: "Назва" },
    { key: "type", label: "Тип", format: (record) => locationTypeLabels[record.type] },
    { key: "city", label: "Місто" },
    { key: "coordinates", label: "Координати", format: (record) => `${record.latitude.toFixed(4)}, ${record.longitude.toFixed(4)}`, sortValue: (record) => record.latitude },
    { key: "address", label: "Адреса" },
  ],
  fields: [
    { key: "name", label: "Назва пункту", type: "text", maxLength: 120 },
    { key: "type", label: "Тип пункту", type: "select", options: locationTypes, defaultValue: "warehouse" },
    { key: "city", label: "Місто", type: "text", maxLength: 80 },
    { key: "address", label: "Адреса", type: "text", maxLength: 200 },
    { key: "latitude", label: "Широта", type: "number", min: -90, max: 90, step: 0.0001, hint: "Від −90 до 90." },
    { key: "longitude", label: "Довгота", type: "number", min: -180, max: 180, step: 0.0001, hint: "Від −180 до 180." },
  ],
};

const tariffCatalog = {
  title: "Тарифи",
  headingLevel: "h2",
  singular: "тариф",
  description: "Ставки за відстань і вагу та надбавки за тип вантажу.",
  service: tariffs,
  searchFields: ["cargoType"],
  recordLabel: (record) => cargoTypeLabels[record.cargoType],
  filters: [{ key: "cargoType", label: "Тип вантажу", options: cargoTypes }],
  columns: [
    { key: "cargoType", label: "Тип вантажу", format: (record) => cargoTypeLabels[record.cargoType] },
    { key: "pricePerKm", label: "Ціна за км, грн" },
    { key: "pricePerTon", label: "Ціна за тонну, грн" },
    { key: "surchargeMultiplier", label: "Множник надбавки" },
    { key: "minimumCost", label: "Мінімальна вартість, грн" },
  ],
  fields: [
    { key: "cargoType", label: "Тип вантажу", type: "select", options: cargoTypes },
    { key: "pricePerKm", label: "Ціна за км, грн", type: "number", min: 0, max: 100000, step: 0.01 },
    { key: "pricePerTon", label: "Ціна за тонну, грн", type: "number", min: 0, max: 100000, step: 0.01 },
    { key: "surchargeMultiplier", label: "Множник надбавки", type: "number", min: 1, max: 10, step: 0.01, hint: "1 — без надбавки." },
    { key: "minimumCost", label: "Мінімальна вартість, грн", type: "number", min: 0, max: 1000000, step: 0.01 },
  ],
};

export function mount(container) {
  const header = document.createElement("section");
  header.className = "page-heading";
  const title = document.createElement("h1");
  title.textContent = "Пункти й тарифи";
  const description = document.createElement("p");
  description.textContent = "Керування географічними пунктами та правилами розрахунку вартості перевезень.";
  header.append(title, description);

  const locationRoot = document.createElement("div");
  const tariffRoot = document.createElement("div");
  container.replaceChildren(header, locationRoot, tariffRoot);

  const cleanupLocations = mountCatalog(locationRoot, locationCatalog);
  const cleanupTariffs = mountCatalog(tariffRoot, tariffCatalog);
  return () => {
    cleanupLocations();
    cleanupTariffs();
  };
}
