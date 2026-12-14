import { getRole } from "../core/auth.js";
import * as clients from "../data/clients.js";
import * as locations from "../data/locations.js";
import { calculatePrice } from "../data/pricing.js";
import * as tariffs from "../data/tariffs.js";
import * as orders from "../data/orders.js";
import { appendField, element, formatMoney, locationLabel } from "./order-ui.js";

const cargoTypes = [
  { value: "standard", label: "Звичайний" },
  { value: "fragile", label: "Крихкий" },
  { value: "hazardous", label: "Небезпечний" },
  { value: "refrigerated", label: "Рефрижератор" },
];

function addFieldset(form, legendText) {
  const fieldset = element("fieldset", "order-form__group");
  fieldset.append(element("legend", "", legendText));
  const fields = element("div", "order-form__grid");
  fieldset.append(fields);
  form.append(fieldset);
  return fields;
}

function getLocalDateValue(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function renderBreakdown(container, quote, origin, destination) {
  container.replaceChildren();
  container.append(element("h2", "", "Розрахунок вартості"));
  const route = element("p", "price-route", `${locationLabel(origin)} → ${locationLabel(destination)} · ${quote.distanceKm.toLocaleString("uk-UA")} км`);
  const lines = [
    ["Відстань × тариф за км", quote.distanceCharge],
    ["Вага × тариф за тонну", quote.weightCharge],
    ["Надбавка за тип вантажу", quote.cargoSurcharge],
    ...(quote.minimumAdjustment > 0 ? [["Доплата до мінімальної вартості", quote.minimumAdjustment]] : []),
  ];
  const list = element("dl", "price-breakdown");
  for (const [label, value] of lines) {
    list.append(element("dt", "", label), element("dd", "", formatMoney(value)));
  }
  const total = element("p", "price-total", `Разом: ${formatMoney(quote.total)}`);
  container.append(route, list, total);
}

export function mount(container) {
  const isGuest = getRole() === "guest";
  const heading = element("section", "page-heading");
  heading.append(
    element("h1", "", "Розрахувати вартість і подати заявку"),
    element("p", "", "Вкажіть маршрут і параметри вантажу. Вартість оновлюється автоматично за чинним тарифом."),
  );

  const form = element("form", "order-form");
  const status = element("p", "order-message");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const error = element("p", "order-message order-message--error");
  error.setAttribute("role", "alert");
  const quoteRegion = element("section", "price-card");
  quoteRegion.setAttribute("aria-live", "polite");
  quoteRegion.setAttribute("aria-label", "Попередній розрахунок вартості");
  quoteRegion.append(element("h2", "", "Розрахунок вартості"), element("p", "price-placeholder", "Оберіть маршрут і заповніть параметри вантажу."));

  if (isGuest) {
    const clientFields = addFieldset(form, "Контактні дані");
    appendField(clientFields, { name: "clientName", label: "Назва компанії або ПІБ", minLength: 2, maxLength: 120, autocomplete: "organization" });
    appendField(clientFields, {
      name: "clientType",
      label: "Тип клієнта",
      type: "select",
      options: [
        { value: "company", label: "Компанія" },
        { value: "individual", label: "Фізична особа" },
      ],
    });
    appendField(clientFields, { name: "contactPerson", label: "Контактна особа", maxLength: 100, autocomplete: "name" });
    appendField(clientFields, { name: "phone", label: "Телефон", type: "tel", pattern: "\\+380[0-9]{9}", placeholder: "+380XXXXXXXXX", autocomplete: "tel" });
    appendField(clientFields, { name: "email", label: "Email", type: "email", maxLength: 254, autocomplete: "email" });
    appendField(clientFields, { name: "address", label: "Адреса", maxLength: 200, autocomplete: "street-address" });
  } else {
    const clientFields = addFieldset(form, "Клієнт");
    appendField(clientFields, {
      name: "clientId",
      label: "Клієнт",
      type: "select",
      options: clients.list().map((client) => ({ value: client.id, label: `${client.name} — ${client.contactPerson}` })),
    });
  }

  const routeFields = addFieldset(form, "Маршрут і дата");
  const locationOptions = locations.list().map((location) => ({ value: location.id, label: locationLabel(location) }));
  const originControl = appendField(routeFields, { name: "originId", label: "Пункт відправлення", type: "select", options: locationOptions });
  const destinationControl = appendField(routeFields, { name: "destinationId", label: "Пункт призначення", type: "select", options: locationOptions });
  appendField(routeFields, {
    name: "loadingDate",
    label: "Дата завантаження",
    type: "date",
    min: getLocalDateValue(),
  });

  const cargoFields = addFieldset(form, "Вантаж");
  appendField(cargoFields, { name: "cargo", label: "Назва вантажу", minLength: 2, maxLength: 200 });
  const cargoTypeControl = appendField(cargoFields, { name: "cargoType", label: "Тип вантажу", type: "select", options: cargoTypes });
  appendField(cargoFields, { name: "weightTons", label: "Вага, т", type: "number", min: 0.01, max: 100, step: 0.01 });
  appendField(cargoFields, { name: "volumeM3", label: "Об'єм, м³", type: "number", min: 0.01, max: 300, step: 0.01 });
  appendField(cargoFields, { name: "packageCount", label: "Кількість місць", type: "number", min: 1, max: 10000, step: 1 });
  appendField(cargoFields, { name: "specialConditions", label: "Особливі умови", type: "textarea", required: false, maxLength: 500, hint: "Необов'язково, до 500 символів." });

  const submit = element("button", "button button--primary", "Подати заявку");
  submit.type = "submit";
  const formActions = element("div", "order-form__actions");
  formActions.append(submit);
  form.append(formActions);

  const content = element("div", "order-page");
  content.append(heading, status, error, form, quoteRegion);
  container.replaceChildren(content);

  let latestQuote = null;
  const refreshQuote = () => {
    latestQuote = null;
    error.textContent = "";
    const originId = originControl.value;
    const destinationId = destinationControl.value;
    const cargoType = cargoTypeControl.value;
    const weightTons = Number(form.elements.weightTons.value);
    if (!originId || !destinationId || !cargoType || !Number.isFinite(weightTons) || weightTons <= 0) {
      quoteRegion.replaceChildren(element("h2", "", "Розрахунок вартості"), element("p", "price-placeholder", "Оберіть маршрут, тип і вагу вантажу."));
      return;
    }
    if (originId === destinationId) {
      quoteRegion.replaceChildren(element("h2", "", "Розрахунок вартості"), element("p", "order-message order-message--error", "Пункти відправлення та призначення мають відрізнятися."));
      return;
    }
    const tariff = tariffs.list().find((item) => item.cargoType === cargoType);
    const origin = locations.get(originId);
    const destination = locations.get(destinationId);
    try {
      latestQuote = calculatePrice({
        distanceKm: locations.distanceBetween(originId, destinationId),
        weightTons,
        cargoType,
      }, tariff);
      renderBreakdown(quoteRegion, latestQuote, origin, destination);
    } catch (quoteError) {
      quoteRegion.replaceChildren(element("h2", "", "Розрахунок вартості"), element("p", "order-message order-message--error", quoteError.message));
    }
  };

  for (const control of [originControl, destinationControl, cargoTypeControl, form.elements.weightTons]) {
    control.addEventListener("input", refreshQuote);
    control.addEventListener("change", refreshQuote);
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    status.textContent = "";
    error.textContent = "";
    if (!latestQuote || !form.reportValidity()) {
      if (!latestQuote) error.textContent = "Спочатку перевірте маршрут і розрахунок вартості.";
      return;
    }

    let client;
    try {
      if (isGuest) {
        client = clients.createPublicDraft({
          name: form.elements.clientName.value.trim(),
          contactPerson: form.elements.contactPerson.value.trim(),
          phone: form.elements.phone.value.trim(),
          email: form.elements.email.value.trim(),
          address: form.elements.address.value.trim(),
          type: form.elements.clientType.value,
        });
      } else {
        client = clients.get(form.elements.clientId.value);
      }

      const order = orders.create({
        clientId: client.id,
        cargo: form.elements.cargo.value.trim(),
        cargoType: cargoTypeControl.value,
        originId: originControl.value,
        destinationId: destinationControl.value,
        loadingDate: form.elements.loadingDate.value,
        weightTons: Number(form.elements.weightTons.value),
        volumeM3: Number(form.elements.volumeM3.value),
        packageCount: Number(form.elements.packageCount.value),
        specialConditions: form.elements.specialConditions.value.trim(),
        distanceKm: latestQuote.distanceKm,
        cost: latestQuote.total,
      });
      const confirmation = element("p", "order-success", `Заявку ${order.number} створено. Вартість: ${formatMoney(order.cost)}.`);
      const trackingLink = element("a", "", "Відстежити заявку");
      trackingLink.href = `#/tracking/${encodeURIComponent(order.number)}`;
      const successPanel = element("div", "order-success-panel");
      successPanel.append(confirmation, trackingLink);
      if (!isGuest) {
        const detailLink = element("a", "", "Переглянути заявку");
        detailLink.href = `#/orders/${encodeURIComponent(order.number)}`;
        successPanel.append(detailLink);
      }
      form.replaceWith(successPanel);
      status.textContent = "Заявку успішно подано.";
    } catch (submitError) {
      let cleanupMessage = "";
      if (client && isGuest && !orders.list().some((order) => order.clientId === client.id)) {
        try {
          clients.removePublicDraft(client.id);
        } catch (cleanupError) {
          cleanupMessage = cleanupError instanceof Error
            ? ` Чернетку клієнта не вдалося видалити: ${cleanupError.message}`
            : " Чернетку клієнта не вдалося видалити.";
        }
      }
      const message = submitError instanceof Error ? submitError.message : "Не вдалося подати заявку.";
      error.textContent = `${message}${cleanupMessage}`;
    }
  });
}
