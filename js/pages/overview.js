import { element } from "./order-ui.js";

export function mount(container, { role }) {
  const section = element("section", "page-heading");
  section.append(
    element("h1", "", "Огляд"),
    element("p", "", "Оперативний огляд роботи логістичного підприємства."),
  );
  const actions = element("div", "order-detail__actions");
  const primaryLink = element("a", "button button--primary", role === "guest" ? "Розрахувати вартість і подати заявку" : "Перейти до заявок");
  primaryLink.href = role === "guest" ? "#/quote" : "#/orders";
  actions.append(primaryLink);
  if (role === "guest") {
    const trackingLink = element("a", "button button--secondary", "Відстежити заявку");
    trackingLink.href = "#/tracking";
    actions.append(trackingLink);
  }
  container.replaceChildren(section, actions);
}
