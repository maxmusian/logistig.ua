import { requireRole, ROLES } from "../core/auth.js";
import * as analytics from "../data/analytics.js";
import * as clientsService from "../data/clients.js";
import * as ordersService from "../data/orders.js";
import * as trackingService from "../data/tracking-events.js";
import * as tripsService from "../data/trips.js";
import * as vehiclesService from "../data/vehicles.js";
import * as driversService from "../data/drivers.js";
import { element, formatDate } from "./order-ui.js";

const reports = [
  ["period", "Звіт за період"],
  ["clients", "За клієнтами"],
  ["vehicles", "За автомобілями"],
  ["drivers", "За водіями"],
  ["overdue", "Прострочені доставки"],
  ["maintenance", "Наближення ТО"],
];
const moneyFormat = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 });
const numberFormat = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 });

function makeSelect(labelText, name, options) {
  const wrapper = element("label", "report-tools__field", labelText);
  const select = element("select");
  select.name = name;
  for (const [value, label] of options) {
    const option = element("option", "", label);
    option.value = value;
    select.append(option);
  }
  wrapper.append(select);
  return { wrapper, select };
}

function makeDateInput(labelText, name, value) {
  const wrapper = element("label", "report-tools__field", labelText);
  const input = element("input");
  input.type = "date";
  input.name = name;
  input.required = true;
  input.value = value;
  wrapper.append(input);
  return { wrapper, input };
}

function formatReportValue(value, header) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value !== "number") return String(value);
  if (header.includes("грн")) return moneyFormat.format(value);
  if (header.includes("%")) return `${numberFormat.format(value)}%`;
  return numberFormat.format(value);
}

function renderTable(report) {
  const table = element("table", "analytics-table");
  const head = element("thead");
  const headerRow = element("tr");
  report.headers.forEach((header) => headerRow.append(element("th", "", header)));
  head.append(headerRow);
  const body = element("tbody");
  for (const values of report.rows) {
    const row = element("tr");
    values.forEach((value, index) => {
      const cell = element("td", "", formatReportValue(value, report.headers[index]));
      cell.dataset.label = report.headers[index];
      cell.setAttribute("aria-label", `${report.headers[index]}: ${String(value ?? "")}`);
      row.append(cell);
    });
    body.append(row);
  }
  table.append(head, body);
  return table;
}

function dateStamp(date) {
  return analytics.localDateKey(date);
}

function setPreset(preset, start, end, now) {
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  if (preset === "week") first.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  if (preset === "month") first.setDate(1);
  if (preset === "quarter") {
    first.setMonth(Math.floor(first.getMonth() / 3) * 3, 1);
  }
  start.value = dateStamp(first);
  end.value = dateStamp(now);
}

function csvCell(value) {
  let text = String(value ?? "");
  if (typeof value !== "number" && /^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function downloadCsv(report, startDate, endDate) {
  const rows = [report.headers, ...report.rows];
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = element("a");
  link.href = url;
  link.download = `zvit-${report.title.toLowerCase().replaceAll(/[^a-zа-яіїє0-9]+/gi, "-")}-${startDate}-${endDate}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function mount(container) {
  requireRole([ROLES.dispatcher, ROLES.admin]);
  const now = new Date();
  const today = dateStamp(now);
  const monthStart = `${today.slice(0, 7)}-01`;
  const heading = element("section", "page-heading reports-heading");
  heading.append(
    element("h1", "", "Звіти"),
    element("p", "", "Формуйте зведення, експортуйте дані у CSV або друкуйте звіти."),
  );
  const form = element("form", "report-tools");
  form.setAttribute("aria-label", "Параметри звіту");
  const typeControl = makeSelect("Тип звіту", "reportType", reports);
  const startControl = makeDateInput("Від дати", "startDate", monthStart);
  const endControl = makeDateInput("До дати", "endDate", today);
  const presets = element("div", "report-preset-buttons");
  presets.setAttribute("aria-label", "Швидкий вибір періоду");
  const presetButtons = [
    ["week", "Тиждень"],
    ["month", "Місяць"],
    ["quarter", "Квартал"],
  ].map(([preset, label]) => {
    const button = element("button", "button button--secondary", label);
    button.type = "button";
    button.dataset.preset = preset;
    presets.append(button);
    return button;
  });
  const apply = element("button", "button button--primary", "Показати звіт");
  apply.type = "submit";
  const exportButton = element("button", "button button--secondary", "Експортувати CSV");
  exportButton.type = "button";
  const printButton = element("button", "button button--secondary no-print", "Друкувати");
  printButton.type = "button";
  form.append(
    typeControl.wrapper,
    startControl.wrapper,
    endControl.wrapper,
    presets,
    apply,
    exportButton,
    printButton,
  );
  const status = element("p", "report-status", "Завантаження звіту…");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const output = element("section", "report-output");
  output.setAttribute("aria-live", "polite");
  let currentReport = null;
  let dateFiltersEnabled = true;

  function updateDateControls() {
    dateFiltersEnabled = !["overdue", "maintenance"].includes(typeControl.select.value);
    startControl.input.disabled = !dateFiltersEnabled;
    endControl.input.disabled = !dateFiltersEnabled;
    presetButtons.forEach((button) => {
      button.disabled = !dateFiltersEnabled;
    });
  }

  function render() {
    currentReport = null;
    updateDateControls();
    const reportInput = {
      orders: ordersService.list(),
      trips: tripsService.list(),
      trackingEvents: trackingService.list(),
      clients: clientsService.list(),
      vehicles: vehiclesService.list(),
      drivers: driversService.list(),
      now,
      startDate: startControl.input.value,
      endDate: endControl.input.value,
    };
    currentReport = analytics.buildReport(typeControl.select.value, reportInput);
    const title = element("h2", "", currentReport.title);
    const dateText = dateFiltersEnabled
      ? `Період: ${formatDate(reportInput.startDate)} — ${formatDate(reportInput.endDate)}`
      : "Звіт відображає поточний стан системи.";
    const range = element("p", "report-footnote", dateText);
    const content = currentReport.rows.length
      ? renderTable(currentReport)
      : element("p", "report-empty", currentReport.emptyMessage);
    output.replaceChildren(title, range, content);
    status.textContent = currentReport.rows.length
      ? `Звіт сформовано. Рядків: ${currentReport.rows.length}.`
      : currentReport.emptyMessage;
    status.setAttribute("role", "status");
  }

  function showReportError(error) {
    currentReport = null;
    output.replaceChildren();
    status.textContent = `Не вдалося сформувати звіт: ${error instanceof Error ? error.message : String(error)}`;
    status.setAttribute("role", "alert");
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      render();
    } catch (error) {
      showReportError(error);
    }
  });
  typeControl.select.addEventListener("change", () => {
    try {
      render();
    } catch (error) {
      showReportError(error);
    }
  });
  for (const button of presetButtons) {
    button.addEventListener("click", () => {
      setPreset(button.dataset.preset, startControl.input, endControl.input, now);
      try {
        render();
      } catch (error) {
        showReportError(error);
      }
    });
  }
  exportButton.addEventListener("click", () => {
    if (!currentReport) {
      status.textContent = "Спочатку сформуйте звіт.";
      status.setAttribute("role", "alert");
      return;
    }
    try {
      downloadCsv(currentReport, startControl.input.value, endControl.input.value);
      status.textContent = "CSV сформовано й передано браузеру для завантаження.";
      status.setAttribute("role", "status");
    } catch (error) {
      status.textContent = `Не вдалося експортувати CSV: ${error instanceof Error ? error.message : String(error)}`;
      status.setAttribute("role", "alert");
    }
  });
  printButton.addEventListener("click", () => window.print());

  container.replaceChildren(heading, form, status, output);
  try {
    render();
  } catch (error) {
    showReportError(error);
  }
}
