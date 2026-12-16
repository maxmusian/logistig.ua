import { getRole } from "./auth.js";
import { initAuthControls } from "./auth-ui.js";

const routes = [
  {
    path: "/overview",
    label: "Огляд",
    title: "Огляд",
    roles: ["guest", "dispatcher", "driver", "admin"],
    load: () => import("../pages/overview.js"),
  },
  {
    path: "/orders",
    label: "Заявки",
    title: "Заявки",
    roles: ["dispatcher", "admin"],
    load: () => import("../pages/orders.js"),
  },
  {
    path: "/quote",
    label: "Розрахувати вартість",
    title: "Розрахувати вартість і подати заявку",
    roles: ["guest", "dispatcher", "admin"],
    menuRoles: ["guest"],
    load: () => import("../pages/quote.js"),
  },
  {
    path: "/orders/:number/ttn",
    title: "Товарно-транспортна накладна",
    roles: ["dispatcher", "admin"],
    load: () => import("../pages/consignment-note.js"),
  },
  {
    path: "/orders/:number",
    title: "Заявка",
    roles: ["dispatcher", "admin"],
    load: () => import("../pages/order-detail.js"),
  },
  {
    path: "/trips/new",
    title: "Створення рейсу",
    roles: ["dispatcher", "admin"],
    load: () => import("../pages/trip-form.js"),
  },
  {
    path: "/trips/:number/route-sheet",
    title: "Маршрутний лист",
    roles: ["dispatcher", "driver", "admin"],
    load: () => import("../pages/route-sheet.js"),
  },
  {
    path: "/trips/:number",
    title: "Рейс",
    roles: ["dispatcher", "driver", "admin"],
    load: () => import("../pages/trip-detail.js"),
  },
  {
    path: "/trips",
    label: "Рейси",
    title: "Рейси",
    roles: ["dispatcher", "driver", "admin"],
    load: () => import("../pages/trips.js"),
  },
  {
    path: "/vehicles",
    label: "Транспорт",
    title: "Транспорт",
    roles: ["dispatcher", "admin"],
    load: () => import("../pages/vehicles.js"),
  },
  {
    path: "/drivers",
    label: "Водії",
    title: "Водії",
    roles: ["dispatcher", "admin"],
    load: () => import("../pages/drivers.js"),
  },
  {
    path: "/clients",
    label: "Клієнти",
    title: "Клієнти",
    roles: ["dispatcher", "admin"],
    load: () => import("../pages/clients.js"),
  },
  {
    path: "/locations",
    label: "Пункти й тарифи",
    title: "Пункти й тарифи",
    roles: ["dispatcher", "admin"],
    load: () => import("../pages/locations.js"),
  },
  {
    path: "/tracking",
    label: "Відстеження",
    title: "Відстеження",
    roles: ["guest", "dispatcher", "driver", "admin"],
    load: () => import("../pages/tracking.js"),
  },
  {
    path: "/tracking/:number",
    roles: ["guest", "dispatcher", "driver", "admin"],
    load: () => import("../pages/tracking.js"),
  },
  {
    path: "/reports",
    label: "Звіти",
    title: "Звіти",
    roles: ["dispatcher", "admin"],
    load: () => import("../pages/reports.js"),
  },
  {
    path: "/administration",
    label: "Адміністрування",
    title: "Адміністрування",
    roles: ["admin"],
    load: () => import("../pages/administration.js"),
  },
  {
    path: "/users",
    label: "Користувачі",
    title: "Облікові записи",
    roles: ["admin"],
    load: () => import("../pages/users.js"),
  },
];

const main = document.querySelector("#main-content");
const navigation = document.querySelector("#primary-navigation");
const authButton = document.querySelector("#auth-button");
const authStatus = document.querySelector("#auth-status");
let activeCleanup = null;
let renderSequence = 0;

function getLocation() {
  const hash = window.location.hash || "#/overview";
  const separator = hash.indexOf("?");
  const pathname = (separator === -1 ? hash : hash.slice(0, separator)).slice(1) || "/overview";
  const queryString = separator === -1 ? "" : hash.slice(separator + 1);
  const segments = pathname.split("/").filter(Boolean);

  return { pathname, segments, query: new URLSearchParams(queryString) };
}

function matchRoute(segments) {
  for (const route of routes) {
    const patternSegments = route.path.split("/").filter(Boolean);
    if (patternSegments.length !== segments.length) continue;

    const params = {};
    let matches = true;
    for (let index = 0; index < patternSegments.length; index += 1) {
      const expected = patternSegments[index];
      if (expected.startsWith(":")) {
        try {
          params[expected.slice(1)] = decodeURIComponent(segments[index]);
        } catch {
          matches = false;
          break;
        }
      } else if (expected !== segments[index]) {
        matches = false;
        break;
      }
    }
    if (matches) return { route, params };
  }
  return null;
}

function renderNavigation() {
  const role = getRole();
  const menuRoutes = routes.filter((route) => route.label && (route.menuRoles || route.roles).includes(role));
  const activePath = `/${getLocation().segments[0] || "overview"}`;
  const activeRoute = menuRoutes.find((route) => route.path === activePath);
  const selectLabel = document.createElement("label");
  selectLabel.className = "navigation-select";
  const selectCaption = document.createElement("span");
  selectCaption.textContent = "Розділ";
  const select = document.createElement("select");
  select.className = "navigation-select__control";
  select.setAttribute("aria-label", "Перейти до розділу");
  if (!activeRoute) {
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Оберіть розділ";
    placeholder.disabled = true;
    placeholder.selected = true;
    select.append(placeholder);
  }
  for (const route of menuRoutes) {
    const option = document.createElement("option");
    option.value = route.path;
    option.textContent = route.label;
    select.append(option);
  }
  select.value = activeRoute?.path || "";
  select.addEventListener("change", () => {
    if (select.value) window.location.hash = `#${select.value}`;
  });
  selectLabel.append(selectCaption, select);

  const links = menuRoutes.map((route) => {
    const link = document.createElement("a");
    link.className = "nav-link";
    link.href = `#${route.path}`;
    link.textContent = route.label;
    if (route.path === activeRoute?.path) link.setAttribute("aria-current", "page");
    return link;
  });
  navigation.replaceChildren(selectLabel, ...links);
}

function showMessage(title, description) {
  document.title = `${title} — Логістик`;
  const section = document.createElement("section");
  section.className = "page-heading";
  const heading = document.createElement("h1");
  heading.textContent = title;
  const summary = document.createElement("p");
  summary.textContent = description;
  section.append(heading, summary);
  main.replaceChildren(section);
}

async function renderRoute() {
  const sequence = ++renderSequence;
  if (typeof activeCleanup === "function") {
    activeCleanup();
    activeCleanup = null;
  }

  const { segments, query } = getLocation();
  const match = matchRoute(segments);
  if (!match) {
    showMessage("Сторінку не знайдено", "Перевірте адресу або скористайтеся меню навігації.");
    renderNavigation();
    return;
  }

  const role = getRole();
  if (!match.route.roles.includes(role)) {
    showMessage("Доступ заборонено", "Поточний обліковий запис не має дозволу відкривати цей розділ.");
    renderNavigation();
    return;
  }

  try {
    const page = await match.route.load();
    if (sequence !== renderSequence) return;
    const cleanup = page.mount(main, { params: match.params, query, role });
    activeCleanup = typeof cleanup === "function" ? cleanup : page.cleanup ?? null;
    document.title = `${match.route.title || "Відстеження"} — Логістик`;
  } catch (error) {
    if (sequence === renderSequence) {
      showMessage("Не вдалося завантажити сторінку", "Оновіть сторінку або поверніться до огляду.");
    }
    console.error("Помилка завантаження модуля сторінки:", error);
  }
  renderNavigation();
}

window.addEventListener("hashchange", renderRoute);
initAuthControls(authButton, authStatus, () => renderRoute());
renderRoute();
