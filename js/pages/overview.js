import { getSession, ROLES } from "../core/auth.js";
import * as analytics from "../data/analytics.js";
import * as clientsService from "../data/clients.js";
import * as ordersService from "../data/orders.js";
import * as trackingService from "../data/tracking-events.js";
import * as tripsService from "../data/trips.js";
import * as vehiclesService from "../data/vehicles.js";
import { element, formatMoney } from "./order-ui.js";

const CHART_URL = "https://cdn.jsdelivr.net/npm/chart.js@4.4.7/+esm";
const CHART_COLORS = [
  "--color-chart-1",
  "--color-chart-2",
  "--color-chart-3",
  "--color-chart-4",
  "--color-chart-5",
  "--color-chart-6",
];
const numberFormat = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 });

function dateInput(labelText, name, value) {
  const wrapper = element("label", "overview-tools__field", labelText);
  const input = element("input");
  input.type = "date";
  input.name = name;
  input.value = value;
  input.required = true;
  wrapper.append(input);
  return { wrapper, input };
}

function tableForChart(headers, rows, emptyText) {
  const wrap = element("div", "analytics-table-wrap");
  const table = element("table", "analytics-table");
  const head = element("thead");
  const headerRow = element("tr");
  headers.forEach((value) => headerRow.append(element("th", "", value)));
  head.append(headerRow);
  const body = element("tbody");
  if (rows.length === 0) {
    const row = element("tr");
    const cell = element("td", "analytics-empty", emptyText);
    cell.colSpan = headers.length;
    row.append(cell);
    body.append(row);
  } else {
    rows.forEach((values) => {
      const row = element("tr");
      values.forEach((value, index) => {
        const cell = element("td", "", String(value));
        cell.dataset.label = headers[index];
        cell.setAttribute("aria-label", `${headers[index]}: ${value}`);
        row.append(cell);
      });
      body.append(row);
    });
  }
  table.append(head, body);
  wrap.append(table);
  return wrap;
}

function chartDescriptors(data, palette, moneyFormat) {
  const colors = palette;
  const statusCounts = analytics.getStatusCounts(data.orders);
  const series = analytics.aggregateTimeSeries({
    orders: data.orders,
    trips: data.trips,
    trackingEvents: data.trackingEvents,
    startDate: data.startDate,
    endDate: data.endDate,
    granularity: data.granularity,
  });
  const topClients = analytics.getTopClients(data, 5);
  const vehicleLoad = analytics.getVehicleLoadData(data);
  const fuel = analytics.getVehicleFuelData(data);
  return [
    {
      title: "Заявки за статусами",
      wide: false,
      headers: ["Статус", "Кількість"],
      rows: statusCounts.map((item) => [item.status, item.count]),
      hasData: data.orders.length > 0,
      config: {
        type: "doughnut",
        data: {
          labels: statusCounts.map((item) => item.status),
          datasets: [{
            data: statusCounts.map((item) => item.count),
            backgroundColor: statusCounts.map((_, index) => colors[index % colors.length]),
            borderColor: "#ffffff",
            borderWidth: 2,
          }],
        },
        options: {
          plugins: { legend: { position: "bottom" } },
        },
      },
    },
    {
      title: `Дохід і перевезення за ${data.granularity === "week" ? "тижнями" : "днями"}`,
      wide: true,
      headers: ["Період", "Дохід, грн", "Завершені рейси"],
      rows: series.map((item) => [item.label, moneyFormat(item.revenue), item.transports]),
      hasData: series.some((item) => item.revenue > 0 || item.transports > 0),
      config: {
        type: "line",
        data: {
          labels: series.map((item) => item.label),
          datasets: [
            {
              label: "Дохід, грн",
              data: series.map((item) => item.revenue),
              borderColor: colors[0],
              backgroundColor: colors[0],
              yAxisID: "y",
              tension: 0.25,
            },
            {
              label: "Завершені рейси",
              data: series.map((item) => item.transports),
              borderColor: colors[1],
              backgroundColor: colors[1],
              yAxisID: "y1",
              tension: 0.25,
            },
          ],
        },
        options: {
          interaction: { mode: "index", intersect: false },
          scales: {
            y: { beginAtZero: true, title: { display: true, text: "Дохід, грн" } },
            y1: {
              beginAtZero: true,
              position: "right",
              grid: { drawOnChartArea: false },
              title: { display: true, text: "Рейси" },
              ticks: { precision: 0 },
            },
          },
        },
      },
    },
    {
      title: "Топ-5 клієнтів за доходом",
      wide: false,
      headers: ["Клієнт", "Дохід, грн"],
      rows: topClients.map((item) => [item.name, moneyFormat(item.revenue)]),
      hasData: topClients.length > 0,
      config: {
        type: "bar",
        data: {
          labels: topClients.map((item) => item.name),
          datasets: [{
            label: "Дохід, грн",
            data: topClients.map((item) => item.revenue),
            backgroundColor: topClients.map((_, index) => colors[index % colors.length]),
          }],
        },
        options: {
          indexAxis: "y",
          scales: { x: { beginAtZero: true } },
          plugins: { legend: { display: false } },
        },
      },
    },
    {
      title: "Поточне завантаження автопарку",
      wide: false,
      headers: ["Автомобіль", "Завантаження"],
      rows: vehicleLoad.map((item) => [item.label, `${numberFormat.format(item.value)}%`]),
      hasData: vehicleLoad.length > 0,
      config: {
        type: "bar",
        data: {
          labels: vehicleLoad.map((item) => item.label),
          datasets: [{
            label: "Завантаження, %",
            data: vehicleLoad.map((item) => item.value),
            backgroundColor: colors[2],
          }],
        },
        options: {
          scales: { y: { beginAtZero: true, max: 100, ticks: { callback: (value) => `${value}%` } } },
          plugins: { legend: { display: false } },
        },
      },
    },
    {
      title: "Орієнтовна витрата пального за рейсами періоду",
      wide: true,
      headers: ["Автомобіль", "Пальне, л"],
      rows: fuel.map((item) => [item.label, numberFormat.format(item.value)]),
      hasData: fuel.length > 0,
      config: {
        type: "bar",
        data: {
          labels: fuel.map((item) => item.label),
          datasets: [{
            label: "Пальне, л",
            data: fuel.map((item) => item.value),
            backgroundColor: colors[4],
          }],
        },
        options: {
          scales: { y: { beginAtZero: true } },
          plugins: { legend: { display: false } },
        },
      },
    },
  ];
}

function snapshotForRole(role) {
  let orders = ordersService.list();
  let trips = tripsService.list();
  let vehicles = vehiclesService.list();
  let clients = clientsService.list();
  let trackingEvents = trackingService.list();
  if (role === ROLES.driver) {
    const session = getSession();
    trips = trips.filter((trip) => trip.driverId === session?.driverId);
    const orderIds = new Set(trips.flatMap((trip) => trip.orderIds));
    const vehicleIds = new Set(trips.map((trip) => trip.vehicleId));
    orders = orders.filter((order) => orderIds.has(order.id));
    trackingEvents = trackingEvents.filter((event) => orderIds.has(event.orderId));
    vehicles = vehicles.filter((vehicle) => vehicleIds.has(vehicle.id));
    const clientIds = new Set(orders.map((order) => order.clientId));
    clients = clients.filter((client) => clientIds.has(client.id));
  }
  return { orders, trips, vehicles, clients, trackingEvents };
}

export function mount(container, { role }) {
  const heading = element("section", "page-heading");
  heading.append(
    element("h1", "", "Огляд"),
    element(
      "p",
      "",
      role === ROLES.guest
        ? "Розрахуйте вартість перевезення, подайте заявку та відстежуйте її стан у будь-який час."
        : "Ключові показники та перебіг перевезень за вибраний період.",
    ),
  );
  if (role === ROLES.guest) {
    const snapshot = snapshotForRole(role);
    const stats = element("section", "guest-overview__stats");
    stats.setAttribute("aria-label", "Показники системи");
    const statsHeading = element("h2", "guest-overview__section-title", "Система зараз");
    const metrics = [
      ["Заявок у системі", snapshot.orders.length],
      ["Заявок у дорозі", snapshot.orders.filter((order) => order.status === "У дорозі").length],
      ["Транспортних засобів", snapshot.vehicles.length],
    ];
    const metricCards = metrics.map(([label, value]) => {
      const card = element("article", "guest-overview__metric");
      card.append(
        element("span", "guest-overview__metric-label", label),
        element("strong", "guest-overview__metric-value", String(value)),
      );
      return card;
    });
    stats.append(statsHeading, ...metricCards);

    const actions = element("section", "guest-overview__actions");
    actions.setAttribute("aria-label", "Дії без входу");
    const actionsHeading = element("h2", "guest-overview__section-title", "Що можна зробити без входу");
    const services = [
      {
        number: "01",
        title: "Оформити перевезення",
        description: "Вкажіть маршрут і параметри вантажу, перегляньте розрахунок та надішліть заявку.",
        label: "Розрахувати вартість",
        href: "#/quote",
      },
      {
        number: "02",
        title: "Відстежити заявку",
        description: "Перевірте поточний статус і перебіг доставки за номером заявки.",
        label: "Перейти до відстеження",
        href: "#/tracking",
      },
    ];
    const serviceCards = services.map((service) => {
      const card = element("article", "guest-overview__service");
      card.append(
        element("span", "guest-overview__service-number", service.number),
        element("h3", "", service.title),
        element("p", "", service.description),
      );
      const link = element("a", "button button--primary", service.label);
      link.href = service.href;
      card.append(link);
      return card;
    });
    actions.append(actionsHeading, ...serviceCards);
    container.replaceChildren(heading, stats, actions);
    return;
  }

  const now = new Date();
  const today = analytics.localDateKey(now);
  const startOfMonth = `${today.slice(0, 7)}-01`;
  const tools = element("form", "overview-tools");
  tools.setAttribute("aria-label", "Параметри огляду");
  const start = dateInput("Від дати", "startDate", startOfMonth);
  const end = dateInput("До дати", "endDate", today);
  const granularityLabel = element("label", "overview-tools__field", "Групування");
  const granularity = element("select");
  granularity.name = "granularity";
  [["day", "За днями"], ["week", "За тижнями"]].forEach(([value, label]) => {
    const option = element("option", "", label);
    option.value = value;
    granularity.append(option);
  });
  granularityLabel.append(granularity);
  const apply = element("button", "button button--primary", "Оновити");
  apply.type = "submit";
  tools.append(start.wrapper, end.wrapper, granularityLabel, apply);
  const status = element("p", "overview-status", "Завантаження даних…");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const kpis = element("section", "overview-kpis");
  kpis.setAttribute("aria-label", "Ключові показники");
  const charts = element("section", "overview-charts");
  charts.setAttribute("aria-label", "Графіки");
  container.replaceChildren(heading, tools, status, kpis, charts);

  let ChartConstructor = null;
  let chartFailure = "";
  let chartInstances = [];
  let cancelled = false;
  const localeMoney = (value) => formatMoney(value);

  function destroyCharts() {
    chartInstances.forEach((chart) => chart.destroy());
    chartInstances = [];
  }

  function render() {
    destroyCharts();
    const snapshot = snapshotForRole(role);
    const context = {
      ...snapshot,
      startDate: start.input.value,
      endDate: end.input.value,
    };
    const selectedDays = Math.ceil((Date.parse(`${context.endDate}T12:00:00`) - Date.parse(`${context.startDate}T12:00:00`)) / 86_400_000);
    if (selectedDays > 31 && granularity.value === "day") granularity.value = "week";
    context.granularity = granularity.value;
    const kpiValues = analytics.calculateDashboardKpis({
      ...snapshot,
      startDate: context.startDate,
      endDate: context.endDate,
    });
    const values = [
      ["Заявок сьогодні", String(kpiValues.ordersToday)],
      ["У дорозі", String(kpiValues.inTransitOrders)],
      ["Доставлено цього місяця", String(kpiValues.deliveredThisMonth)],
      ["Вчасність доставок", kpiValues.onTimePercent === null ? "Немає даних" : `${numberFormat.format(kpiValues.onTimePercent)}%`],
      ["Завантаження автопарку", kpiValues.fleetLoadPercent === null ? "Немає даних" : `${numberFormat.format(kpiValues.fleetLoadPercent)}%`],
      [`Дохід за період (${kpiValues.deliveredInPeriod} доставок)`, localeMoney(kpiValues.revenue)],
    ];
    kpis.replaceChildren(...values.map(([label, value]) => {
      const card = element("article", "kpi-card");
      card.append(element("span", "kpi-card__label", label), element("strong", "kpi-card__value", value));
      return card;
    }));

    const palette = CHART_COLORS.map((token) => getComputedStyle(document.documentElement).getPropertyValue(token).trim());
    const descriptions = chartDescriptors(context, palette, localeMoney);
    charts.replaceChildren(...descriptions.map((description) => {
      const card = element("article", `chart-card${description.wide ? " chart-card--wide" : ""}`);
      card.append(element("h2", "", description.title));
      const plot = element("div", "chart-card__plot");
      plot.hidden = !ChartConstructor || !description.hasData;
      const canvas = element("canvas");
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", description.title);
      plot.append(canvas);
      const table = tableForChart(
        description.headers,
        description.rows,
        description.hasData ? "Немає записів для цього графіка." : "Дані за вибраний період відсутні.",
      );
      table.hidden = Boolean(ChartConstructor && description.hasData);
      card.append(plot, table);
      if (ChartConstructor && description.hasData) {
        chartInstances.push(new ChartConstructor(canvas, {
          ...description.config,
          options: {
            responsive: true,
            maintainAspectRatio: false,
            ...description.config.options,
          },
        }));
      }
      return card;
    }));

    if (chartFailure) {
      status.textContent = `Не вдалося завантажити графічний модуль: ${chartFailure}. Дані наведено в таблицях.`;
      status.setAttribute("role", "alert");
    } else if (ChartConstructor) {
      status.textContent = "Показники оновлено.";
      status.setAttribute("role", "status");
    } else {
      status.textContent = "Завантаження графічного модуля; поки що дані доступні в таблицях.";
      status.setAttribute("role", "status");
    }
  }

  function showDataError(error) {
    status.textContent = `Не вдалося сформувати огляд: ${error instanceof Error ? error.message : String(error)}`;
    status.setAttribute("role", "alert");
  }

  tools.addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      render();
    } catch (error) {
      showDataError(error);
    }
  });

  try {
    render();
  } catch (error) {
    showDataError(error);
  }

  import(CHART_URL).then((module) => {
    if (cancelled) return;
    const Chart = module.Chart;
    if (typeof Chart !== "function" || !Array.isArray(module.registerables)) {
      throw new TypeError("CDN-модуль не надав сумісний API Chart.js.");
    }
    Chart.register(...module.registerables);
    ChartConstructor = Chart;
    render();
  }).catch((error) => {
    if (cancelled) return;
    chartFailure = "Chart.js недоступний або несумісний із браузером";
    ChartConstructor = null;
    try {
      render();
    } catch (renderError) {
      showDataError(renderError);
    }
  });

  return () => {
    cancelled = true;
    destroyCharts();
  };
}
