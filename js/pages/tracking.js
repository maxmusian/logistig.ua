import * as locations from "../data/locations.js";
import * as orders from "../data/orders.js";
import * as trackingEvents from "../data/tracking-events.js";
import * as trips from "../data/trips.js";
import { getEstimatedArrival, getTripProgress } from "../data/trip-progress.js";
import { element, formatDate, locationLabel } from "./order-ui.js";
import { mountTripMap } from "./trip-map.js";

const ORDER_NUMBER_PATTERN = /^ЗЯВ-\d{8}-\d{4}$/i;

function isValidOrderNumber(number) {
  if (!ORDER_NUMBER_PATTERN.test(number) || Number(number.slice(-4)) === 0) return false;
  const date = `${number.slice(4, 8)}-${number.slice(8, 10)}-${number.slice(10, 12)}`;
  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === date;
}

function renderTrackingResult(container, number) {
  const result = element("section", "tracking-result");
  const order = orders.list().find((item) => item.number.toLocaleLowerCase("uk") === number.trim().toLocaleLowerCase("uk"));
  if (!order) {
    result.append(element("p", "order-message order-message--error", "Заявку не знайдено."));
    container.append(result);
    return null;
  }

  const origin = locations.get(order.originId);
  const destination = locations.get(order.destinationId);
  const currentTrip = trips.getCurrentTrip(order.id);
  result.append(
    element("h2", "", `Заявка ${order.number}`),
    element("p", "tracking-result__status", `Поточний статус: ${order.status}`),
    element("p", "", `${order.cargo} · завантаження ${formatDate(order.loadingDate)}`),
    element("p", "", `${origin ? locationLabel(origin) : "—"} → ${destination ? locationLabel(destination) : "—"}`),
  );

  if (currentTrip) {
    const tripSummary = element("section", "tracking-trip");
    tripSummary.append(
      element("h3", "", currentTrip.status === trips.TRIP_STATUSES.completed ? "Останній рейс" : "Поточний рейс"),
      element("p", "", `${currentTrip.number} · ${currentTrip.status}`),
    );
    if (currentTrip.status === trips.TRIP_STATUSES.inTransit) {
      tripSummary.append(element("p", "", `Пройдено маршруту: ${getTripProgress(currentTrip).toFixed(0)}%`));
    }
    if (order.status === "Доставлена") {
      tripSummary.append(element("p", "", "Доставлено."));
    } else {
      const arrival = getEstimatedArrival(currentTrip);
      tripSummary.append(element("p", "", `Орієнтовна дата доставки: ${arrival ? formatDate(arrival.toISOString()) : "не визначена"}`));
    }
    result.append(tripSummary);
  } else {
    result.append(element("p", "", order.status === "Скасована"
      ? "Доставку скасовано."
      : "Рейс ще не призначено; дата доставки поки невідома."));
  }

  result.append(element("h3", "", "Історія відстеження"));
  const timeline = element("ol", "order-timeline");
  trackingEvents.list()
    .filter((event) => event.orderId === order.id)
    .sort((left, right) => left.occurredAt.localeCompare(right.occurredAt))
    .forEach((event) => {
      const item = element("li", "order-timeline__item");
      item.append(
        element("time", "", formatDate(event.occurredAt)),
        element("strong", "", event.status),
        element("p", "", event.message),
      );
      if (event.locationId) {
        const eventLocation = locations.get(event.locationId);
        if (eventLocation) item.append(element("span", "", locationLabel(eventLocation)));
      }
      timeline.append(item);
    });
  result.append(timeline);
  container.append(result);
  return currentTrip ? mountTripMap(result, currentTrip) : null;
}

export function mount(container, { params, query }) {
  const heading = element("section", "page-heading");
  heading.append(
    element("h1", "", "Відстеження заявки"),
    element("p", "", "Введіть номер заявки, щоб переглянути поточний статус, маршрут і події перевезення."),
  );
  const form = element("form", "tracking-form");
  const label = element("label", "order-filter");
  label.append(element("span", "", "Номер заявки"));
  const input = element("input", "order-control");
  input.type = "search";
  input.name = "number";
  input.required = true;
  input.maxLength = 17;
  input.pattern = "[Зз][Яя][Вв]-[0-9]{8}-[0-9]{4}";
  input.title = "Формат номера: ЗЯВ-РРРРММДД-0001";
  input.autocomplete = "off";
  input.value = params.number || query.get("number") || "";
  const hint = element("small", "order-form__hint", "Формат номера: ЗЯВ-РРРРММДД-0001");
  hint.id = "tracking-number-hint";
  input.setAttribute("aria-describedby", hint.id);
  label.append(input, hint);
  const submit = element("button", "button button--primary", "Знайти");
  submit.type = "submit";
  form.append(label, submit);
  const result = element("div", "tracking-result-region");
  let cleanupMap = null;
  const showResult = () => {
    if (cleanupMap) cleanupMap();
    cleanupMap = null;
    result.replaceChildren();
    input.value = input.value.trim().toLocaleUpperCase("uk");
    if (!isValidOrderNumber(input.value)) {
      result.append(element("p", "order-message order-message--error", "Введіть номер у форматі ЗЯВ-РРРРММДД-0001."));
      return;
    }
    cleanupMap = renderTrackingResult(result, input.value);
  };
  if (input.value) showResult();

  const handleSubmit = (event) => {
    event.preventDefault();
    showResult();
  };
  form.addEventListener("submit", handleSubmit);
  container.replaceChildren(heading, form, result);
  return () => {
    form.removeEventListener("submit", handleSubmit);
    if (cleanupMap) cleanupMap();
  };
}
