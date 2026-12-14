import * as drivers from "../data/drivers.js";
import * as locations from "../data/locations.js";
import * as orders from "../data/orders.js";
import * as trips from "../data/trips.js";
import * as vehicles from "../data/vehicles.js";
import { getSession } from "../core/auth.js";
import { element, formatDate, formatMoney, locationLabel } from "./order-ui.js";

export function mount(container, { params, role }) {
  const trip = trips.get(params.number);
  if (!trip) {
    const missing = element("section", "page-heading");
    missing.append(element("h1", "", "Маршрутний лист не сформовано"), element("p", "", "Рейс за вказаним номером не знайдено."));
    container.replaceChildren(missing);
    return;
  }
  if (role === "driver" && trip.driverId !== getSession()?.driverId) {
    const denied = element("section", "page-heading");
    denied.append(element("h1", "", "Доступ заборонено"), element("p", "", "Маршрутний лист доступний лише призначеному водієві."));
    container.replaceChildren(denied);
    return;
  }

  const vehicle = vehicles.get(trip.vehicleId);
  const driver = drivers.get(trip.driverId);
  const selectedOrders = trip.orderIds.map((id) => orders.get(id)).filter(Boolean);
  const controls = element("div", "order-detail__actions no-print");
  const back = element("a", "button button--secondary", "До рейсу");
  back.href = `#/trips/${encodeURIComponent(trip.number)}`;
  const print = element("button", "button button--primary", "Друк");
  print.type = "button";
  print.addEventListener("click", () => window.print());
  controls.append(back, print);

  const sheet = element("article", "route-sheet");
  const header = element("header", "route-sheet__header");
  header.append(
    element("p", "ttn-sheet__caption", "Логістичне підприємство · навчальний документ"),
    element("h1", "", "Маршрутний лист"),
    element("p", "", `Рейс № ${trip.number} · ${trip.status}`),
  );
  const summary = element("dl", "order-details route-sheet__summary");
  summary.append(
    element("dt", "", "Автомобіль"), element("dd", "", vehicle ? `${vehicle.plate} · ${vehicle.make}` : "—"),
    element("dt", "", "Водій"), element("dd", "", driver?.name || "—"),
    element("dt", "", "Виїзд"), element("dd", "", formatDate(trip.startAt)),
    element("dt", "", "Розрахункове завершення"), element("dd", "", formatDate(trip.endAt)),
    element("dt", "", "Загальна відстань"), element("dd", "", `${trip.routeDistanceKm.toLocaleString("uk-UA")} км`),
    element("dt", "", "Витрата пального / вартість"), element("dd", "", `${trip.fuelConsumptionL} л · ${formatMoney(trip.fuelCost)}`),
  );

  const stopTable = element("table", "ttn-table route-sheet__table");
  stopTable.append(element("caption", "", "Маршрут і вантажні операції"));
  const head = element("thead");
  const headerRow = element("tr");
  for (const label of ["№", "Пункт", "Операції", "Заявки"]) {
    const cell = element("th", "", label);
    cell.scope = "col";
    headerRow.append(cell);
  }
  head.append(headerRow);
  const body = element("tbody");
  trip.stops.forEach((locationId, index) => {
    const location = locations.get(locationId);
    const orderActions = selectedOrders
      .filter((order) => order.originId === locationId || order.destinationId === locationId)
      .map((order) => `${order.number}: ${order.originId === locationId ? "завантаження" : "розвантаження"}`);
    const row = element("tr");
    row.append(
      element("td", "", String(index + 1)),
      element("td", "", location ? `${locationLabel(location)}; ${location.address}` : locationId),
      element("td", "", orderActions.map((action) => action.slice(action.indexOf(":") + 2)).join("; ")),
      element("td", "", orderActions.map((action) => action.slice(0, action.indexOf(":"))).join(", ")),
    );
    body.append(row);
  });
  stopTable.append(head, body);

  const orderTable = element("table", "ttn-table route-sheet__table");
  orderTable.append(element("caption", "", "Перелік заявок у рейсі"));
  const orderBody = element("tbody");
  for (const order of selectedOrders) {
    const row = element("tr");
    row.append(
      element("th", "", order.number),
      element("td", "", `${order.cargo}; ${order.weightTons} т; ${order.volumeM3} м³; ${order.packageCount} місць`),
    );
    orderBody.append(row);
  }
  orderTable.append(orderBody);

  const signature = element("div", "ttn-signatures");
  signature.append(
    element("p", "", "Водій: ____________________"),
    element("p", "", "Диспетчер: ____________________"),
  );
  sheet.append(header, summary, stopTable, orderTable, signature);
  document.title = `Маршрутний лист ${trip.number} — Логістик`;
  container.replaceChildren(controls, sheet);
}
