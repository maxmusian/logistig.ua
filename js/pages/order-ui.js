export function element(tagName, className = "", text = "") {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== "") node.textContent = text;
  return node;
}

export function formatMoney(value) {
  return new Intl.NumberFormat("uk-UA", { style: "currency", currency: "UAH" }).format(value);
}

export function formatDate(value) {
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("uk-UA", { dateStyle: "medium", ...(value.length === 10 ? {} : { timeStyle: "short" }) }).format(date)
    : value;
}

export function locationLabel(location) {
  return `${location.city} — ${location.name}`;
}

export function cargoTypeLabel(value) {
  return ({
    standard: "Звичайний",
    fragile: "Крихкий",
    hazardous: "Небезпечний",
    refrigerated: "Рефрижератор",
  })[value] || value;
}

export function appendField(container, { name, label, type = "text", required = true, options, ...attributes }) {
  const wrapper = element("div", "order-form__field");
  const controlId = `order-${name}`;
  const labelNode = element("label", "", label);
  labelNode.htmlFor = controlId;

  const control = type === "select" ? element("select", "order-control") : element(type === "textarea" ? "textarea" : "input", "order-control");
  control.id = controlId;
  control.name = name;
  control.required = required;

  if (type === "select") {
    const placeholder = element("option", "", "Оберіть значення");
    placeholder.value = "";
    control.append(placeholder);
    for (const option of options || []) {
      const optionNode = element("option", "", option.label);
      optionNode.value = option.value;
      control.append(optionNode);
    }
  } else if (type !== "textarea") {
    control.type = type;
  }

  for (const [key, value] of Object.entries(attributes)) {
    if (key === "hint") continue;
    control[key] = value;
  }
  control.setAttribute("aria-describedby", `${controlId}-hint`);
  const hint = element("small", "order-form__hint", attributes.hint || "");
  hint.id = `${controlId}-hint`;
  wrapper.append(labelNode, control, hint);
  container.append(wrapper);
  return control;
}
