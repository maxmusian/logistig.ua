import * as locations from "../data/locations.js";
import * as orders from "../data/orders.js";
import * as trackingEvents from "../data/tracking-events.js";
import { element, formatDate, locationLabel } from "./order-ui.js";

function renderTrackingResult(container, number) {
  const result = element("section", "tracking-result");
  const order = orders.list().find((item) => item.number.toLocaleLowerCase("uk") === number.trim().toLocaleLowerCase("uk"));
  if (!order) {
    result.append(element("p", "order-message order-message--error", "Заявку з таким номером не знайдено."));
    container.append(result);
    return;
  }

  const origin = locations.get(order.originId);
  const destination = locations.get(order.destinationId);
  result.append(
    element("h2", "", `Заявка ${order.number}`),
    element("p", "tracking-result__status", `Поточний статус: ${order.status}`),
    element("p", "", `${order.cargo} · завантаження ${formatDate(order.loadingDate)}`),
    element("p", "", `${origin ? locationLabel(origin) : "—"} → ${destination ? locationLabel(destination) : "—"}`),
    element("h3", "", "Історія відстеження"),
  );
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
}

export function mount(container, { params, query }) {
  const heading = element("section", "page-heading");
  heading.append(
    element("h1", "", "Відстеження заявки"),
    element("p", "", "Введіть номер заявки, щоб переглянути поточний статус і події перевезення."),
  );
  const form = element("form", "tracking-form");
  const label = element("label", "order-filter");
  label.append(element("span", "", "Номер заявки"));
  const input = element("input", "order-control");
  input.type = "search";
  input.name = "number";
  input.required = true;
  input.autocomplete = "off";
  input.value = params.number || query.get("number") || "";
  label.append(input);
  const submit = element("button", "button button--primary", "Знайти");
  submit.type = "submit";
  form.append(label, submit);
  const result = element("div", "tracking-result-region");
  if (input.value) renderTrackingResult(result, input.value);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    result.replaceChildren();
    renderTrackingResult(result, input.value);
  });
  container.replaceChildren(heading, form, result);
}
