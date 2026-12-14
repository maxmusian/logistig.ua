import { mountCatalog } from "../core/catalog-page.js";
import { getMaintenanceStatus } from "../core/utils.js";
import * as vehicles from "../data/vehicles.js";

const vehicleTypes = [
  { value: "van", label: "Фургон" },
  { value: "box_truck", label: "Тентована вантажівка" },
  { value: "flatbed", label: "Платформа" },
  { value: "refrigerated", label: "Рефрижератор" },
  { value: "tanker", label: "Цистерна" },
  { value: "container", label: "Контейнеровоз" },
  { value: "semi_trailer", label: "Сідловий тягач" },
  { value: "dump_truck", label: "Самоскид" },
];
const vehicleTypeLabels = Object.fromEntries(vehicleTypes.map(({ value, label }) => [value, label]));

const vehicleStatuses = [
  { value: "available", label: "Вільний" },
  { value: "in_transit", label: "У рейсі" },
  { value: "maintenance", label: "На ТО" },
];
const vehicleStatusLabels = Object.fromEntries(vehicleStatuses.map(({ value, label }) => [value, label]));

const maintenanceBadge = (record) => {
  const state = getMaintenanceStatus(record.nextMaintenance);
  if (state === "soon") return { label: "ТО скоро", className: "catalog-badge--warning" };
  if (state === "overdue") return { label: "ТО прострочено", className: "catalog-badge--danger" };
  return { label: "Заплановано", className: "catalog-badge--neutral" };
};

export function mount(container) {
  return mountCatalog(container, {
    title: "Транспорт",
    singular: "транспортний засіб",
    description: "Облік вантажних автомобілів, технічних характеристик і графіка техобслуговування.",
    service: vehicles,
    searchFields: ["plate", "make", "type"],
    recordLabel: (record) => record.plate,
    filters: [
      { key: "condition", label: "Статус", options: vehicleStatuses },
      { key: "type", label: "Тип кузова", options: vehicleTypes },
    ],
    columns: [
      { key: "plate", label: "Держномер" },
      { key: "make", label: "Марка" },
      { key: "type", label: "Тип кузова", format: (record) => vehicleTypeLabels[record.type] },
      { key: "capacityTons", label: "Вантажопідйомність, т", format: (record) => record.capacityTons.toFixed(1) },
      { key: "volumeM3", label: "Об'єм, м³", format: (record) => record.volumeM3.toFixed(1) },
      { key: "fuelConsumptionLPer100Km", label: "Витрата, л/100 км", format: (record) => record.fuelConsumptionLPer100Km.toFixed(1) },
      { key: "condition", label: "Статус", format: (record) => vehicleStatusLabels[record.condition] },
      { key: "nextMaintenance", label: "Наступне ТО" },
      {
        key: "maintenanceStatus",
        label: "Індикатор ТО",
        sortValue: (record) => record.nextMaintenance,
        badge: maintenanceBadge,
      },
    ],
    fields: [
      { key: "plate", label: "Державний номер", type: "text", pattern: "[A-Za-zА-Яа-яІіЇїЄє0-9-]{5,12}", maxLength: 12, hint: "5–12 літер або цифр." },
      { key: "make", label: "Марка", type: "text", maxLength: 80, hint: "Наприклад, Volvo або MAN." },
      { key: "type", label: "Тип кузова", type: "select", options: vehicleTypes },
      { key: "capacityTons", label: "Вантажопідйомність, т", type: "number", min: 0.1, max: 100, step: 0.1 },
      { key: "volumeM3", label: "Об'єм, м³", type: "number", min: 0.1, max: 300, step: 0.1 },
      { key: "fuelConsumptionLPer100Km", label: "Середня витрата, л/100 км", type: "number", min: 0, max: 100, step: 0.1 },
      { key: "condition", label: "Статус", type: "select", options: vehicleStatuses, defaultValue: "available" },
      { key: "nextMaintenance", label: "Дата наступного ТО", type: "date" },
    ],
  });
}
