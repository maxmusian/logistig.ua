import * as clients from "../data/clients.js";
import * as locations from "../data/locations.js";
import * as orders from "../data/orders.js";
import { cargoTypeLabel, element, formatDate, formatMoney, locationLabel } from "./order-ui.js";

function appendRow(tableBody, label, value) {
  const row = element("tr");
  row.append(element("th", "", label), element("td", "", value || "—"));
  tableBody.append(row);
}

export function mount(container, { params }) {
  const order = orders.get(params.number);
  if (!order) {
    const missing = element("section", "page-heading");
    missing.append(element("h1", "", "ТТН не сформовано"), element("p", "", "Заявку за вказаним номером не знайдено."));
    container.replaceChildren(missing);
    return;
  }

  const client = clients.get(order.clientId);
  const origin = locations.get(order.originId);
  const destination = locations.get(order.destinationId);
  const actions = element("div", "order-detail__actions no-print");
  const back = element("a", "button button--secondary", "До заявки");
  back.href = `#/orders/${encodeURIComponent(order.number)}`;
  const printButton = element("button", "button button--primary", "Друк");
  printButton.type = "button";
  printButton.addEventListener("click", () => window.print());
  actions.append(back, printButton);

  const sheet = element("article", "ttn-sheet");
  const masthead = element("header", "ttn-sheet__header");
  masthead.append(
    element("p", "ttn-sheet__caption", "Навчальна форма товарно-транспортної накладної"),
    element("h1", "", "Товарно-транспортна накладна"),
    element("p", "", `№ ${order.number}`),
  );
  const note = element("p", "ttn-sheet__note", "Форма сформована з даних заявки для навчального використання.");
  const table = element("table", "ttn-table");
  const body = element("tbody");
  appendRow(body, "Вантажовідправник / замовник", client ? `${client.name}; ${client.contactPerson}; ${client.phone}; ${client.address}` : "");
  appendRow(body, "Пункт навантаження", origin ? `${locationLabel(origin)}; ${origin.address}` : "");
  appendRow(body, "Пункт розвантаження", destination ? `${locationLabel(destination)}; ${destination.address}` : "");
  appendRow(body, "Дата завантаження", formatDate(order.loadingDate));
  appendRow(body, "Найменування вантажу", order.cargo);
  appendRow(body, "Тип вантажу", cargoTypeLabel(order.cargoType));
  appendRow(body, "Кількість місць", String(order.packageCount));
  appendRow(body, "Вага / об'єм", `${order.weightTons} т / ${order.volumeM3} м³`);
  appendRow(body, "Маршрутна відстань", `${order.distanceKm.toLocaleString("uk-UA")} км`);
  appendRow(body, "Вартість перевезення", formatMoney(order.cost));
  appendRow(body, "Особливі умови", order.specialConditions);
  table.append(body);

  const signatures = element("div", "ttn-signatures");
  signatures.append(
    element("p", "", "Відпустив вантаж: ____________________"),
    element("p", "", "Прийняв вантаж: ____________________"),
    element("p", "", "Водій: ____________________"),
  );
  sheet.append(masthead, note, table, signatures);
  document.title = `ТТН ${order.number} — Логістик`;
  container.replaceChildren(actions, sheet);
}
