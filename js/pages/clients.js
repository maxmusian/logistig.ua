import { mountCatalog } from "../core/catalog-page.js";
import * as clients from "../data/clients.js";

const clientTypes = [
  { value: "company", label: "Компанія" },
  { value: "individual", label: "Фізична особа" },
];

const typeLabels = Object.fromEntries(clientTypes.map(({ value, label }) => [value, label]));

export function mount(container) {
  return mountCatalog(container, {
    title: "Клієнти",
    singular: "клієнта",
    description: "Довідник замовників і контактних осіб логістичного підприємства.",
    service: clients,
    searchFields: ["name", "contactPerson", "phone", "email", "address"],
    recordLabel: (record) => record.name,
    filters: [{ key: "type", label: "Тип клієнта", options: clientTypes }],
    columns: [
      { key: "name", label: "Назва" },
      { key: "contactPerson", label: "Контактна особа" },
      { key: "phone", label: "Телефон" },
      { key: "email", label: "Email" },
      { key: "type", label: "Тип", format: (record) => typeLabels[record.type] },
      { key: "address", label: "Адреса" },
    ],
    fields: [
      { key: "name", label: "Назва", type: "text", maxLength: 120, hint: "Назва компанії або ПІБ фізичної особи." },
      { key: "contactPerson", label: "Контактна особа", type: "text", maxLength: 100 },
      { key: "phone", label: "Телефон", type: "tel", pattern: "\\+380[0-9]{9}", hint: "Формат: +380XXXXXXXXX." },
      { key: "email", label: "Email", type: "email", hint: "Вкажіть дійсну адресу електронної пошти." },
      { key: "address", label: "Адреса", type: "text", maxLength: 200 },
      { key: "type", label: "Тип клієнта", type: "select", options: clientTypes, defaultValue: "company" },
    ],
  });
}
