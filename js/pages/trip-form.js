import * as clients from "../data/clients.js";
import * as drivers from "../data/drivers.js";
import * as locations from "../data/locations.js";
import * as orders from "../data/orders.js";
import * as trips from "../data/trips.js";
import * as vehicles from "../data/vehicles.js";
import { element, formatDate, formatMoney, locationLabel } from "./order-ui.js";

function localDateTimeValue(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function addField(parent, labelText, name, type, options = []) {
  const wrapper = element("label", "order-form__field", labelText);
  const control = element(type === "select" ? "select" : "input", "order-control");
  control.name = name;
  control.required = true;
  if (type === "select") {
    const placeholder = element("option", "", "Оберіть значення");
    placeholder.value = "";
    control.append(placeholder);
    for (const option of options) {
      const optionNode = element("option", "", option.label);
      optionNode.value = option.value;
      control.append(optionNode);
    }
  } else {
    control.type = type;
  }
  wrapper.append(control);
  parent.append(wrapper);
  return control;
}

function stopDescription(locationId, selectedOrders) {
  const location = locations.get(locationId);
  const actions = [];
  for (const order of selectedOrders) {
    if (order.originId === locationId) actions.push(`Завантаження: ${order.number}`);
    if (order.destinationId === locationId) actions.push(`Розвантаження: ${order.number}`);
  }
  return { location, actions };
}

export function mount(container) {
  const heading = element("section", "page-heading");
  heading.append(
    element("h1", "", "Створити рейс"),
    element("p", "", "Оберіть підтверджені заявки та ресурси. Система перевірить завантаження й конфлікти часу."),
  );
  const form = element("form", "order-form");
  const fields = element("div", "order-form__grid");
  const vehicleOptions = vehicles.list().map((vehicle) => ({
    value: vehicle.id,
    label: `${vehicle.plate} · ${vehicle.make} · ${vehicle.condition === "maintenance" ? "на ТО" : vehicle.condition === "in_transit" ? "у рейсі" : "вільне"}`,
  }));
  const driverOptions = drivers.list().map((driver) => ({
    value: driver.id,
    label: `${driver.name} · ${driver.status === "available" ? "вільний" : driver.status === "on_trip" ? "у рейсі" : "неактивний"}`,
  }));
  const availableOrders = orders.list().filter((order) => order.status === "Підтверджена");
  const vehicleControl = addField(fields, "Автомобіль", "vehicleId", "select", vehicleOptions);
  const driverControl = addField(fields, "Водій", "driverId", "select", driverOptions);
  const orderLabel = element("label", "order-form__field", "Підтверджені заявки");
  const orderControl = element("select", "order-control");
  orderControl.name = "orderIds";
  orderControl.multiple = true;
  orderControl.size = Math.min(7, Math.max(4, availableOrders.length));
  orderControl.required = true;
  orderControl.setAttribute("aria-describedby", "trip-order-hint");
  for (const order of availableOrders) {
    const client = clients.get(order.clientId);
    const option = element("option", "", `${order.number} · ${order.cargo} · ${order.weightTons} т, ${order.volumeM3} м³ · ${client?.name || "клієнт"}`);
    option.value = order.id;
    orderControl.append(option);
  }
  orderLabel.append(orderControl);
  fields.append(orderLabel);
  const startControl = addField(fields, "Дата й час виїзду", "startAt", "datetime-local");
  const firstPossibleStart = new Date(Date.now() + 15 * 60_000);
  firstPossibleStart.setSeconds(0, 0);
  startControl.min = localDateTimeValue(new Date());
  startControl.value = localDateTimeValue(firstPossibleStart);
  const schedule = element("p", "order-form__hint", "Перевіряється перетин рейсу з розкладом автомобіля та водія.");
  schedule.id = "trip-order-hint";
  orderLabel.append(schedule);
  form.append(fields);

  const suggestionButton = element("button", "button button--secondary", "Підказати порядок зупинок");
  suggestionButton.type = "button";
  const suggestionActions = element("div", "order-form__actions");
  suggestionActions.append(suggestionButton);
  form.append(suggestionActions);

  const routePanel = element("section", "trip-route-preview");
  routePanel.append(element("h2", "", "Маршрут і завантаження"));
  const routeList = element("ol", "trip-stop-list");
  const metricsPanel = element("section", "trip-metrics");
  metricsPanel.append(element("h2", "", "Попередній розрахунок"));
  const metricsList = element("dl", "price-breakdown");
  metricsPanel.append(metricsList);
  const conflictList = element("ul", "trip-conflicts");
  conflictList.setAttribute("role", "alert");
  const status = element("p", "order-message");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const submit = element("button", "button button--primary", "Створити рейс");
  submit.type = "submit";
  const submitRow = element("div", "order-form__actions");
  submitRow.append(submit);
  form.append(submitRow);
  container.replaceChildren(heading, form, routePanel, metricsPanel, conflictList, status);

  const selectedOrderIds = () => [...orderControl.selectedOptions].map((option) => option.value);
  const refreshPreview = () => {
    const orderIds = selectedOrderIds();
    const selectedOrders = orderIds.map((id) => orders.get(id)).filter(Boolean);
    const startAtValue = startControl.value;
    if (selectedOrders.length === 0 || !vehicleControl.value || !driverControl.value || !startAtValue) {
      routeList.replaceChildren();
      metricsList.replaceChildren();
      conflictList.replaceChildren(element("li", "", "Оберіть авто, водія, час і принаймні одну заявку."));
      return;
    }

    const plan = trips.previewTrip({
      vehicleId: vehicleControl.value,
      driverId: driverControl.value,
      orderIds,
      startAt: new Date(startAtValue).toISOString(),
    });
    routeList.replaceChildren();
    plan.stops.forEach((locationId, index) => {
      const { location, actions } = stopDescription(locationId, selectedOrders);
      const item = element("li", "trip-stop");
      item.append(element("strong", "", `${index + 1}. ${location ? locationLabel(location) : locationId}`));
      for (const action of actions) item.append(element("span", "", action));
      routeList.append(item);
    });
    routePanel.replaceChildren(element("h2", "", "Маршрут і завантаження"), routeList);

    metricsList.replaceChildren();
    if (plan.metrics) {
      const metrics = plan.metrics;
      const lines = [
        ["Загальна відстань", `${metrics.routeDistanceKm.toLocaleString("uk-UA")} км`],
        ["Орієнтовний час у дорозі", `${metrics.estimatedDurationHours} год (${metrics.durationMinutes} хв) при ${metrics.averageSpeedKmh} км/год`],
        ["Витрата пального", `${metrics.fuelConsumptionL} л`],
        ["Вартість пального", formatMoney(metrics.fuelCost)],
        ["Завантаження за вагою", `${metrics.weightUtilizationPercent}%`],
        ["Завантаження за об'ємом", `${metrics.volumeUtilizationPercent}%`],
        ["Максимальне завантаження авто", `${metrics.loadPercent}%`],
        ["Розрахункове завершення", plan.endAt ? formatDate(plan.endAt) : "—"],
      ];
      for (const [label, value] of lines) metricsList.append(element("dt", "", label), element("dd", "", value));
    }
    conflictList.replaceChildren(...plan.errors.map((message) => element("li", "", message)));
    if (plan.errors.length === 0) conflictList.append(element("li", "trip-conflicts__success", "Перевірки призначення пройдено."));
  };

  for (const control of [vehicleControl, driverControl, orderControl, startControl]) {
    control.addEventListener("input", refreshPreview);
    control.addEventListener("change", refreshPreview);
  }
  suggestionButton.addEventListener("click", () => {
    refreshPreview();
    status.textContent = routeList.children.length > 0
      ? "Порядок зупинок сформовано евристикою найближчого сусіда."
      : "Оберіть заявки й ресурси, щоб побудувати маршрут.";
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    status.textContent = "";
    if (!form.reportValidity()) return;
    try {
      const trip = trips.create({
        vehicleId: vehicleControl.value,
        driverId: driverControl.value,
        orderIds: selectedOrderIds(),
        startAt: new Date(startControl.value).toISOString(),
      });
      status.textContent = `Рейс ${trip.number} створено; заявки призначено на перевезення.`;
      window.location.hash = `#/trips/${encodeURIComponent(trip.number)}`;
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Не вдалося створити рейс.";
    }
  });
  refreshPreview();
}
