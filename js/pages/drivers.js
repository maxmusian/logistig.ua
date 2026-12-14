import { mountCatalog } from "../core/catalog-page.js";
import * as drivers from "../data/drivers.js";

const licenseCategories = [
  { value: "C", label: "C" },
  { value: "CE", label: "CE" },
  { value: "C1E", label: "C1E" },
];
const driverStatuses = [
  { value: "available", label: "Вільний" },
  { value: "on_trip", label: "У рейсі" },
  { value: "inactive", label: "Неактивний" },
];
const driverStatusLabels = Object.fromEntries(driverStatuses.map(({ value, label }) => [value, label]));

export function mount(container) {
  return mountCatalog(container, {
    title: "Водії",
    singular: "водія",
    description: "Довідник водіїв, контактних даних і категорій посвідчень.",
    service: drivers,
    searchFields: ["name", "phone", "licenseNumber", "licenseCategories"],
    recordLabel: (record) => record.name,
    filters: [
      { key: "status", label: "Статус", options: driverStatuses },
      { key: "licenseCategories", label: "Категорія прав", options: licenseCategories },
    ],
    columns: [
      { key: "name", label: "ПІБ" },
      { key: "phone", label: "Телефон" },
      { key: "licenseNumber", label: "Посвідчення" },
      { key: "licenseCategories", label: "Категорії прав", format: (record) => record.licenseCategories.join(", ") },
      { key: "status", label: "Статус", format: (record) => driverStatusLabels[record.status] },
    ],
    fields: [
      { key: "name", label: "ПІБ", type: "text", maxLength: 100 },
      { key: "phone", label: "Телефон", type: "tel", pattern: "\\+380[0-9]{9}", hint: "Формат: +380XXXXXXXXX." },
      { key: "licenseNumber", label: "Номер посвідчення", type: "text", pattern: "[A-Z]{2}-[0-9]{6}", maxLength: 9, hint: "Формат: UA-123456." },
      { key: "licenseCategories", label: "Категорії прав", type: "multiselect", options: licenseCategories, hint: "Утримуйте Ctrl (Windows) або ⌘ (Mac), щоб обрати кілька." },
      { key: "status", label: "Статус", type: "select", options: driverStatuses, defaultValue: "available" },
    ],
  });
}
