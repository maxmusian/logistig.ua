import * as drivers from "../data/drivers.js";
import * as locations from "../data/locations.js";
import * as orders from "../data/orders.js";
import * as trips from "../data/trips.js";
import * as vehicles from "../data/vehicles.js";
import { element, formatDate, formatMoney, locationLabel } from "./order-ui.js";

const DEMO_DRIVER_ID = "driver-001";
const statusClass = {
  [trips.TRIP_STATUSES.planned]: "trip-status--planned",
  [trips.TRIP_STATUSES.inTransit]: "trip-status--active",
  [trips.TRIP_STATUSES.completed]: "trip-status--done",
  [trips.TRIP_STATUSES.cancelled]: "trip-status--cancelled",
};

function stopActions(trip, locationId, selectedOrders) {
  const actions = [];
  for (const order of selectedOrders) {
    if (order.originId === locationId) actions.push(`Завантажити ${order.number} · ${order.cargo}`);
    if (order.destinationId === locationId) actions.push(`Розвантажити ${order.number} · ${order.cargo}`);
  }
  return actions;
}

function appendMetric(list, label, value) {
  list.append(element("dt", "", label), element("dd", "", value));
}

export function mount(container, { params, role }) {
  let actionMessage = "";
  let actionError = "";
  const render = () => {
    const trip = trips.get(params.number);
    if (!trip) {
      const missing = element("section", "page-heading");
      missing.append(element("h1", "", "Рейс не знайдено"), element("p", "", "Перевірте номер рейсу або поверніться до розкладу."));
      container.replaceChildren(missing);
      return;
    }
    if (role === "driver" && trip.driverId !== DEMO_DRIVER_ID) {
      const denied = element("section", "page-heading");
      denied.append(element("h1", "", "Доступ заборонено"), element("p", "", "Демонстраційний профіль водія бачить лише призначені йому рейси."));
      container.replaceChildren(denied);
      return;
    }

    const vehicle = vehicles.get(trip.vehicleId);
    const driver = drivers.get(trip.driverId);
    const selectedOrders = trip.orderIds.map((id) => orders.get(id)).filter(Boolean);
    const heading = element("section", "page-heading");
    heading.append(
      element("h1", "", `Рейс ${trip.number}`),
      element("p", "", trip.status),
    );
    const controls = element("div", "order-detail__actions");
    const back = element("a", "button button--secondary", "До розкладу");
    back.href = "#/trips";
    const routeSheet = element("a", "button button--secondary", "Маршрутний лист");
    routeSheet.href = `#/trips/${encodeURIComponent(trip.number)}/route-sheet`;
    controls.append(back, routeSheet);

    const status = element("p", "order-message");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.textContent = actionMessage;
    const error = element("p", "order-message order-message--error");
    error.setAttribute("role", "alert");
    error.textContent = actionError;

    const overview = element("dl", "order-details trip-details");
    appendMetric(overview, "Автомобіль", vehicle ? `${vehicle.plate} · ${vehicle.make}` : "—");
    appendMetric(overview, "Водій", driver?.name || "—");
    appendMetric(overview, "Виїзд", formatDate(trip.startAt));
    appendMetric(overview, "Розрахункове завершення", formatDate(trip.endAt));
    appendMetric(overview, "Маршрутна відстань", `${trip.routeDistanceKm.toLocaleString("uk-UA")} км`);
    appendMetric(overview, "Орієнтовний час у дорозі", `${trip.estimatedDurationHours} год · ${trip.averageSpeedKmh} км/год`);
    appendMetric(overview, "Вантаж", `${trip.totalWeightTons} т · ${trip.totalVolumeM3} м³`);
    appendMetric(overview, "Завантаження", `${trip.loadPercent}% (вага ${trip.weightUtilizationPercent}%, об'єм ${trip.volumeUtilizationPercent}%)`);
    appendMetric(overview, "Витрата пального", `${trip.fuelConsumptionL} л`);
    appendMetric(overview, "Вартість пального", formatMoney(trip.fuelCost));

    const routeSection = element("section", "trip-route-preview");
    routeSection.append(element("h2", "", "Зупинки й вантажні операції"));
    const stopList = element("ol", "trip-stop-list");
    for (const [index, locationId] of trip.stops.entries()) {
      const location = locations.get(locationId);
      const item = element("li", "trip-stop");
      item.append(element("strong", "", `${index + 1}. ${location ? locationLabel(location) : locationId}`));
      for (const action of stopActions(trip, locationId, selectedOrders)) {
        item.append(element("span", "", action));
      }
      stopList.append(item);
    }
    routeSection.append(stopList);

    const orderSection = element("section", "trip-orders");
    orderSection.append(element("h2", "", "Заявки рейсу"));
    const orderList = element("ul");
    for (const order of selectedOrders) {
      const item = element("li");
      const route = `${locations.get(order.originId)?.city || "—"} → ${locations.get(order.destinationId)?.city || "—"}`;
      const label = `${order.number} · ${order.cargo} · ${order.weightTons} т / ${order.volumeM3} м³ · ${route} · ${order.status}`;
      if (role !== "driver") {
        const link = element("a", "", label);
        link.href = `#/orders/${encodeURIComponent(order.number)}`;
        item.append(link);
      } else {
        item.textContent = label;
      }
      orderList.append(item);
    }
    orderSection.append(orderList);

    const transitionSection = element("section", "order-transitions");
    transitionSection.append(element("h2", "", "Керування рейсом"));
    const nextStatuses = trips.getAllowedNextStatuses(trip.status)
      .filter((nextStatus) => !(role === "driver" && nextStatus === trips.TRIP_STATUSES.cancelled));
    if (nextStatuses.length === 0) {
      transitionSection.append(element("p", "", "Подальші зміни статусу недоступні."));
    } else {
      const buttons = element("div", "order-detail__actions");
      for (const nextStatus of nextStatuses) {
        const button = element("button", `button ${nextStatus === trips.TRIP_STATUSES.cancelled ? "button--danger" : "button--primary"}`, nextStatus);
        button.type = "button";
        const startNotReached = nextStatus === trips.TRIP_STATUSES.inTransit && Date.parse(trip.startAt) > Date.now();
        button.disabled = startNotReached;
        if (startNotReached) button.title = "Виїзд можна відмітити не раніше запланованого часу.";
        button.addEventListener("click", () => {
          actionMessage = "";
          actionError = "";
          try {
            trips.transitionStatus(trip.id, nextStatus);
            actionMessage = `Статус рейсу змінено на «${nextStatus}». Заявки й ресурси синхронізовано.`;
          } catch (transitionError) {
            actionError = transitionError instanceof Error ? transitionError.message : "Не вдалося змінити статус рейсу.";
          }
          render();
        });
        buttons.append(button);
      }
      transitionSection.append(buttons);
    }

    container.replaceChildren(heading, controls, status, error, overview, routeSection, orderSection, transitionSection);
    const statusText = element("span", `trip-status ${statusClass[trip.status] || ""}`, trip.status);
    heading.querySelector("p").replaceChildren(statusText);
  };
  render();
}
