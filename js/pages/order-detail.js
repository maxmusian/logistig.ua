import * as clients from "../data/clients.js";
import * as locations from "../data/locations.js";
import * as orders from "../data/orders.js";
import * as trackingEvents from "../data/tracking-events.js";
import { cargoTypeLabel, element, formatDate, formatMoney, locationLabel } from "./order-ui.js";

function appendDetail(list, label, value) {
  list.append(element("dt", "", label), element("dd", "", value || "—"));
}

export function mount(container, { params }) {
  let actionMessage = "";
  let actionError = "";

  const render = () => {
    const order = orders.get(params.number);
    if (!order) {
      const missing = element("section", "page-heading");
      missing.append(element("h1", "", "Заявку не знайдено"), element("p", "", "Перевірте номер заявки або поверніться до списку."));
      container.replaceChildren(missing);
      return;
    }

    const client = clients.get(order.clientId);
    const origin = locations.get(order.originId);
    const destination = locations.get(order.destinationId);
    const heading = element("section", "page-heading");
    heading.append(
      element("h1", "", `Заявка ${order.number}`),
      element("p", "", `${order.cargo} · ${order.status}`),
    );
    const actions = element("div", "order-detail__actions");
    const back = element("a", "button button--secondary", "До списку заявок");
    back.href = "#/orders";
    const print = element("a", "button button--secondary", "Друк ТТН");
    print.href = `#/orders/${encodeURIComponent(order.number)}/ttn`;
    actions.append(back, print);

    const status = element("p", "order-message");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.textContent = actionMessage;
    const error = element("p", "order-message order-message--error");
    error.setAttribute("role", "alert");
    error.textContent = actionError;

    const details = element("dl", "order-details");
    appendDetail(details, "Клієнт", client?.name);
    appendDetail(details, "Контакт", client ? `${client.contactPerson}, ${client.phone}, ${client.email}` : "");
    appendDetail(details, "Вантаж", order.cargo);
    appendDetail(details, "Тип вантажу", cargoTypeLabel(order.cargoType));
    appendDetail(details, "Пункт відправлення", origin ? locationLabel(origin) : "");
    appendDetail(details, "Пункт призначення", destination ? locationLabel(destination) : "");
    appendDetail(details, "Дата завантаження", formatDate(order.loadingDate));
    appendDetail(details, "Вага / об'єм", `${order.weightTons} т / ${order.volumeM3} м³`);
    appendDetail(details, "Кількість місць", String(order.packageCount));
    appendDetail(details, "Відстань", `${order.distanceKm.toLocaleString("uk-UA")} км`);
    appendDetail(details, "Вартість", formatMoney(order.cost));
    appendDetail(details, "Особливі умови", order.specialConditions);

    const historySection = element("section", "order-history");
    historySection.append(element("h2", "", "Історія статусів"));
    const timeline = element("ol", "order-timeline");
    const events = trackingEvents.list()
      .filter((event) => event.orderId === order.id)
      .sort((left, right) => left.occurredAt.localeCompare(right.occurredAt));
    for (const event of events) {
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
    }
    if (events.length === 0) timeline.append(element("li", "", "Подій відстеження поки немає."));
    historySection.append(timeline);

    const transitionSection = element("section", "order-transitions");
    transitionSection.append(element("h2", "", "Змінити статус"));
    const allowed = orders.getAllowedNextStatuses(order.status);
    if (allowed.length === 0) {
      transitionSection.append(element("p", "", "Для завершеного статусу подальші переходи заборонені."));
    } else {
      const controls = element("div", "order-detail__actions");
      for (const nextStatus of allowed) {
        const button = element("button", `button ${nextStatus === "Скасована" ? "button--danger" : "button--primary"}`, nextStatus);
        button.type = "button";
        button.addEventListener("click", () => {
          actionMessage = "";
          actionError = "";
          try {
            orders.transitionStatus(order.id, nextStatus, {
              locationId: nextStatus === "Доставлена" ? order.destinationId : undefined,
            });
            actionMessage = `Статус змінено на «${nextStatus}». Подію додано до історії відстеження.`;
          } catch (transitionError) {
            actionError = transitionError instanceof Error ? transitionError.message : "Не вдалося змінити статус.";
          }
          render();
        });
        controls.append(button);
      }
      transitionSection.append(controls);
    }

    container.replaceChildren(heading, actions, status, error, details, historySection, transitionSection);
  };

  render();
}
