import * as drivers from "../data/drivers.js";
import * as trips from "../data/trips.js";
import * as vehicles from "../data/vehicles.js";
import { getSession } from "../core/auth.js";
import { element, formatDate } from "./order-ui.js";

const DAY_NAMES = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
const STATUS_CLASS = {
  [trips.TRIP_STATUSES.planned]: "trip-status--planned",
  [trips.TRIP_STATUSES.inTransit]: "trip-status--active",
  [trips.TRIP_STATUSES.completed]: "trip-status--done",
  [trips.TRIP_STATUSES.cancelled]: "trip-status--cancelled",
};

function localDateKey(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function startOfWeek(date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

function tripLink(trip, label = trip.number) {
  const link = element("a", "trip-link", label);
  link.href = `#/trips/${encodeURIComponent(trip.number)}`;
  return link;
}

export function mount(container, { role }) {
  let weekStart = startOfWeek(new Date());
  const ownTripsOnly = role === "driver";
  const driverId = getSession()?.driverId;
  const heading = element("section", "page-heading");
  heading.append(
    element("h1", "", "Рейси"),
    element("p", "", ownTripsOnly
      ? "Розклад рейсів, призначених вашому обліковому запису водія."
      : "Тижневий календар, контроль завантаження й планування перевезень."),
  );
  const createLink = element("a", "button button--primary", "Створити рейс");
  createLink.href = "#/trips/new";
  const toolbar = element("div", "trip-calendar-toolbar");
  const previous = element("button", "button button--secondary", "Попередній тиждень");
  previous.type = "button";
  const next = element("button", "button button--secondary", "Наступний тиждень");
  next.type = "button";
  const weekLabel = element("p", "trip-week-label");
  toolbar.append(previous, weekLabel, next);
  const calendar = element("section", "trip-calendar");
  calendar.setAttribute("aria-label", "Тижневий календар рейсів");

  const tableWrap = element("div", "catalog-table-wrap");
  const table = element("table", "catalog-table trip-table");
  table.append(element("caption", "", "Усі рейси"));
  const head = element("thead");
  const header = element("tr");
  for (const label of ["Номер", "Виїзд", "Автомобіль", "Водій", "Заявки", "Відстань", "Статус", "Дії"]) {
    const th = element("th", "", label);
    th.scope = "col";
    header.append(th);
  }
  head.append(header);
  const body = element("tbody");
  table.append(head, body);
  tableWrap.append(table);
  const emptyWeek = element("p", "trip-empty-week");
  const page = element("section", "trips-page");
  page.append(heading);
  if (!ownTripsOnly) page.append(createLink);
  page.append(toolbar, calendar, emptyWeek, tableWrap);
  container.replaceChildren(page);

  const visibleTrips = () => trips.list()
    .filter((trip) => !ownTripsOnly || trip.driverId === driverId)
    .sort((left, right) => left.startAt.localeCompare(right.startAt));

  const renderCalendar = () => {
    calendar.replaceChildren();
    const lastDay = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6);
    weekLabel.textContent = `${formatDate(localDateKey(weekStart))} — ${formatDate(localDateKey(lastDay))}`;
    const tripsByDay = new Map();
    for (const trip of visibleTrips()) {
      const dateKey = localDateKey(new Date(trip.startAt));
      if (!tripsByDay.has(dateKey)) tripsByDay.set(dateKey, []);
      tripsByDay.get(dateKey).push(trip);
    }

    for (let index = 0; index < 7; index += 1) {
      const date = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + index);
      const key = localDateKey(date);
      const day = element("section", "trip-calendar__day");
      day.append(element("h2", "", `${DAY_NAMES[index]} · ${new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "short" }).format(date)}`));
      const cards = tripsByDay.get(key) || [];
      for (const trip of cards) {
        const card = element("article", `trip-calendar__card ${STATUS_CLASS[trip.status] || ""}`);
        card.append(
          tripLink(trip),
          element("span", "", new Intl.DateTimeFormat("uk-UA", { hour: "2-digit", minute: "2-digit" }).format(new Date(trip.startAt))),
          element("span", "", trip.status),
        );
        day.append(card);
      }
      calendar.append(day);
    }
    emptyWeek.textContent = tripsByDay.size === 0 || ![...tripsByDay.keys()].some((key) => (
      key >= localDateKey(weekStart) && key <= localDateKey(lastDay)
    )) ? "У вибраному тижні рейсів немає." : "";
  };

  const renderRows = () => {
    body.replaceChildren();
    const list = visibleTrips();
    if (list.length === 0) {
      const row = element("tr");
      const cell = element("td", "catalog-empty", "Рейсів для цього профілю немає.");
      cell.colSpan = 8;
      row.append(cell);
      body.append(row);
      return;
    }
    for (const trip of list) {
      const vehicle = vehicles.get(trip.vehicleId);
      const driver = drivers.get(trip.driverId);
      const row = element("tr");
      const values = [
        ["Номер", trip.number],
        ["Виїзд", formatDate(trip.startAt)],
        ["Автомобіль", vehicle?.plate || "—"],
        ["Водій", driver?.name || "—"],
        ["Заявки", String(trip.orderIds.length)],
        ["Відстань", `${trip.routeDistanceKm.toLocaleString("uk-UA")} км`],
        ["Статус", trip.status],
      ];
      for (const [label, value] of values) {
        const cell = element("td", "", value);
        cell.dataset.label = label;
        if (label === "Статус") cell.classList.add("trip-status", STATUS_CLASS[trip.status] || "");
        row.append(cell);
      }
      const actionCell = element("td");
      actionCell.dataset.label = "Дії";
      actionCell.append(tripLink(trip, "Деталі"));
      row.append(actionCell);
      body.append(row);
    }
  };

  previous.addEventListener("click", () => {
    weekStart.setDate(weekStart.getDate() - 7);
    renderCalendar();
  });
  next.addEventListener("click", () => {
    weekStart.setDate(weekStart.getDate() + 7);
    renderCalendar();
  });
  renderCalendar();
  renderRows();
}
