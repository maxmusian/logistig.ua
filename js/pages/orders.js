import * as clients from "../data/clients.js";
import * as locations from "../data/locations.js";
import * as orders from "../data/orders.js";
import { cargoTypeLabel, element, formatDate, formatMoney, locationLabel } from "./order-ui.js";

const STATUSES = ["Нова", "Підтверджена", "Призначена на рейс", "У дорозі", "Доставлена", "Скасована"];
const PAGE_SIZE = 8;

function addSelectFilter(parent, labelText, name, options) {
  const label = element("label", "order-filter");
  label.append(element("span", "", labelText));
  const select = element("select", "order-control");
  select.name = name;
  const allOption = element("option", "", "Усі");
  allOption.value = "";
  select.append(allOption);
  for (const option of options) {
    const node = element("option", "", option.label);
    node.value = option.value;
    select.append(node);
  }
  label.append(select);
  parent.append(label);
  return select;
}

function csvCell(value) {
  return `"${String(value ?? "").replaceAll("\"", "\"\"")}"`;
}

function createCsv(records, clientById, locationById) {
  const columns = [
    ["Номер заявки", (order) => order.number],
    ["Клієнт", (order) => clientById.get(order.clientId)?.name],
    ["Вантаж", (order) => order.cargo],
    ["Тип вантажу", (order) => cargoTypeLabel(order.cargoType)],
    ["Пункт відправлення", (order) => locationLabel(locationById.get(order.originId))],
    ["Пункт призначення", (order) => locationLabel(locationById.get(order.destinationId))],
    ["Дата завантаження", (order) => order.loadingDate],
    ["Вага, т", (order) => order.weightTons],
    ["Об'єм, м³", (order) => order.volumeM3],
    ["Місць", (order) => order.packageCount],
    ["Відстань, км", (order) => order.distanceKm],
    ["Вартість, грн", (order) => order.cost],
    ["Статус", (order) => order.status],
  ];
  const lines = [
    columns.map(([label]) => csvCell(label)).join(","),
    ...records.map((order) => columns.map(([, value]) => csvCell(value(order))).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

export function mount(container, { query }) {
  let currentPage = 1;
  const heading = element("section", "page-heading");
  heading.append(
    element("h1", "", "Заявки"),
    element("p", "", "Перегляд, пошук, фільтрування та експорт заявок на перевезення."),
  );
  const toolbar = element("div", "order-toolbar");
  const searchLabel = element("label", "order-filter");
  searchLabel.append(element("span", "", "Пошук за номером"));
  const search = element("input", "order-control");
  search.type = "search";
  search.name = "number";
  search.autocomplete = "off";
  search.setAttribute("aria-label", "Пошук за номером заявки");
  search.value = query.get("number") || "";
  searchLabel.append(search);
  toolbar.append(searchLabel);
  const statusFilter = addSelectFilter(toolbar, "Статус", "status", STATUSES.map((status) => ({ value: status, label: status })));
  const clientFilter = addSelectFilter(toolbar, "Клієнт", "clientId", clients.list().map((client) => ({ value: client.id, label: client.name })));
  const fromLabel = element("label", "order-filter");
  fromLabel.append(element("span", "", "З дати завантаження"));
  const fromDate = element("input", "order-control");
  fromDate.type = "date";
  fromDate.name = "from";
  fromLabel.append(fromDate);
  toolbar.append(fromLabel);
  const toLabel = element("label", "order-filter");
  toLabel.append(element("span", "", "До дати завантаження"));
  const toDate = element("input", "order-control");
  toDate.type = "date";
  toDate.name = "to";
  toLabel.append(toDate);
  toolbar.append(toLabel);

  const createLink = element("a", "button button--primary", "Нова заявка");
  createLink.href = "#/quote";
  const exportButton = element("button", "button button--secondary", "Експорт CSV");
  exportButton.type = "button";
  const actions = element("div", "order-toolbar__actions");
  actions.append(createLink, exportButton);
  toolbar.append(actions);

  const statusMessage = element("p", "order-message");
  statusMessage.setAttribute("role", "status");
  statusMessage.setAttribute("aria-live", "polite");
  const tableWrap = element("div", "catalog-table-wrap");
  const table = element("table", "catalog-table order-table");
  const caption = element("caption", "", "Список заявок");
  const columns = ["Номер", "Клієнт", "Вантаж", "Маршрут", "Завантаження", "Вага", "Вартість", "Статус", "Дії"];
  const head = element("thead");
  const headerRow = element("tr");
  for (const title of columns) {
    const th = element("th", "", title);
    th.scope = "col";
    headerRow.append(th);
  }
  head.append(headerRow);
  const body = element("tbody");
  table.append(caption, head, body);
  tableWrap.append(table);

  const pagination = element("div", "catalog-pagination");
  const pageInfo = element("p", "catalog-page-info");
  const previous = element("button", "button button--secondary", "Попередня");
  previous.type = "button";
  const next = element("button", "button button--secondary", "Наступна");
  next.type = "button";
  pagination.append(pageInfo, previous, next);
  const page = element("section", "orders-page");
  page.append(heading, toolbar, statusMessage, tableWrap, pagination);
  container.replaceChildren(page);

  const clientById = new Map(clients.list().map((client) => [client.id, client]));
  const locationById = new Map(locations.list().map((location) => [location.id, location]));
  const filteredOrders = () => {
    const numberTerm = search.value.trim().toLocaleLowerCase("uk");
    return orders.list()
      .filter((order) => !numberTerm || order.number.toLocaleLowerCase("uk").includes(numberTerm))
      .filter((order) => !statusFilter.value || order.status === statusFilter.value)
      .filter((order) => !clientFilter.value || order.clientId === clientFilter.value)
      .filter((order) => !fromDate.value || order.loadingDate >= fromDate.value)
      .filter((order) => !toDate.value || order.loadingDate <= toDate.value)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  };

  const renderRows = () => {
    const matches = filteredOrders();
    const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
    currentPage = Math.min(currentPage, pageCount);
    const visible = matches.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
    body.replaceChildren();

    if (fromDate.value && toDate.value && fromDate.value > toDate.value) {
      statusMessage.textContent = "Початок періоду не може бути пізніше його завершення.";
    } else {
      statusMessage.textContent = matches.length ? "" : "Заявок за вибраними умовами не знайдено.";
    }

    if (visible.length === 0) {
      const row = element("tr");
      const cell = element("td", "catalog-empty", "Немає записів для відображення.");
      cell.colSpan = columns.length;
      row.append(cell);
      body.append(row);
    } else {
      for (const order of visible) {
        const client = clientById.get(order.clientId);
        const origin = locationById.get(order.originId);
        const destination = locationById.get(order.destinationId);
        const row = element("tr");
        const values = [
          ["Номер", order.number],
          ["Клієнт", client?.name || "—"],
          ["Вантаж", `${order.cargo} (${cargoTypeLabel(order.cargoType)})`],
          ["Маршрут", `${origin ? locationLabel(origin) : "—"} → ${destination ? locationLabel(destination) : "—"}`],
          ["Завантаження", formatDate(order.loadingDate)],
          ["Вага", `${order.weightTons} т`],
          ["Вартість", formatMoney(order.cost)],
          ["Статус", order.status],
        ];
        for (const [label, value] of values) {
          const cell = element("td", "", value);
          cell.dataset.label = label;
          row.append(cell);
        }
        const actionCell = element("td");
        actionCell.dataset.label = "Дії";
        const details = element("a", "button button--secondary button--small", "Відкрити");
        details.href = `#/orders/${encodeURIComponent(order.number)}`;
        actionCell.append(details);
        row.append(actionCell);
        body.append(row);
      }
    }

    const start = matches.length ? (currentPage - 1) * PAGE_SIZE + 1 : 0;
    const end = Math.min(currentPage * PAGE_SIZE, matches.length);
    pageInfo.textContent = `Показано ${start}–${end} із ${matches.length}. Сторінка ${currentPage} із ${pageCount}.`;
    previous.disabled = currentPage <= 1;
    next.disabled = currentPage >= pageCount;
  };

  const refresh = () => {
    currentPage = 1;
    renderRows();
  };
  for (const control of [search, statusFilter, clientFilter, fromDate, toDate]) {
    control.addEventListener("input", refresh);
    control.addEventListener("change", refresh);
  }
  previous.addEventListener("click", () => { currentPage -= 1; renderRows(); });
  next.addEventListener("click", () => { currentPage += 1; renderRows(); });
  exportButton.addEventListener("click", () => {
    const csv = createCsv(filteredOrders(), clientById, locationById);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = element("a");
    link.href = url;
    link.download = `zayavky-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    statusMessage.textContent = "CSV-файл підготовлено для завантаження.";
  });

  renderRows();
}
