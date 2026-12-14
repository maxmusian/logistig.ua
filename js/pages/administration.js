import { mountPlaceholder } from "../core/page.js";
import { restoreDemoData } from "../core/store.js";
import { getSettings, updateSettings } from "../data/settings.js";
import * as trips from "../data/trips.js";
import { getTripProgress } from "../data/trip-progress.js";
import { element } from "./order-ui.js";

export function mount(container) {
  mountPlaceholder(container, "Адміністрування", "Керування користувачами та налаштуваннями системи.");

  const section = container.querySelector(".page-heading");
  const simulationPanel = element("section", "trip-simulation");
  simulationPanel.append(
    element("h2", "", "Демонстрація руху рейсів"),
    element("p", "", "Збільшуйте прогрес активного рейсу; для його заявок буде додано подію відстеження."),
  );
  const simulationList = element("div", "trip-simulation__list");
  const simulationStatus = element("p", "action-status");
  simulationStatus.setAttribute("role", "status");
  simulationStatus.setAttribute("aria-live", "polite");
  simulationPanel.append(simulationList, simulationStatus);

  const renderSimulation = () => {
    simulationList.replaceChildren();
    const activeTrips = trips.list().filter((trip) => trip.status === trips.TRIP_STATUSES.inTransit);
    if (activeTrips.length === 0) {
      simulationList.append(element("p", "", "Наразі немає рейсів у дорозі."));
      return;
    }

    for (const trip of activeTrips) {
      const row = element("div", "trip-simulation__row");
      const details = element("p", "", `${trip.number} · пройдено ${getTripProgress(trip).toFixed(0)}%`);
      const simulate = element("button", "button button--secondary", "Імітувати рух");
      simulate.type = "button";
      simulate.disabled = getTripProgress(trip) >= 100;
      simulate.addEventListener("click", () => {
        simulationStatus.textContent = "";
        try {
          const updated = trips.simulateMovement(trip.id);
          simulationStatus.textContent = `Рейс ${updated.number}: ${getTripProgress(updated).toFixed(0)}%; подію відстеження записано.`;
        } catch (error) {
          simulationStatus.textContent = error instanceof Error ? error.message : "Не вдалося імітувати рух рейсу.";
        }
        renderSimulation();
      });
      row.append(details, simulate);
      simulationList.append(row);
    }
  };
  renderSimulation();

  const button = document.createElement("button");
  button.className = "button button--danger";
  button.type = "button";
  button.textContent = "Скинути демо-дані";

  const status = document.createElement("p");
  status.className = "action-status";
  status.setAttribute("aria-live", "polite");

  const settings = getSettings();
  const settingsForm = document.createElement("form");
  settingsForm.className = "system-settings-form";
  const settingsTitle = document.createElement("h2");
  settingsTitle.textContent = "Параметри планування рейсів";
  const speedLabel = document.createElement("label");
  speedLabel.textContent = "Середня швидкість, км/год";
  const speedInput = document.createElement("input");
  speedInput.className = "catalog-control";
  speedInput.type = "number";
  speedInput.name = "averageSpeedKmh";
  speedInput.min = "20";
  speedInput.max = "120";
  speedInput.step = "1";
  speedInput.required = true;
  speedInput.value = String(settings.averageSpeedKmh);
  speedLabel.append(speedInput);

  const fuelLabel = document.createElement("label");
  fuelLabel.textContent = "Ціна пального, грн/л";
  const fuelInput = document.createElement("input");
  fuelInput.className = "catalog-control";
  fuelInput.type = "number";
  fuelInput.name = "fuelPricePerLiter";
  fuelInput.min = "0.01";
  fuelInput.max = "1000";
  fuelInput.step = "0.01";
  fuelInput.required = true;
  fuelInput.value = String(settings.fuelPricePerLiter);
  fuelLabel.append(fuelInput);
  const settingsStatus = document.createElement("p");
  settingsStatus.className = "action-status";
  settingsStatus.setAttribute("role", "status");
  settingsStatus.setAttribute("aria-live", "polite");
  const saveSettings = document.createElement("button");
  saveSettings.className = "button button--primary";
  saveSettings.type = "submit";
  saveSettings.textContent = "Зберегти налаштування";
  settingsForm.append(settingsTitle, speedLabel, fuelLabel, saveSettings, settingsStatus);

  const handleSettingsSubmit = (event) => {
    event.preventDefault();
    if (!settingsForm.reportValidity()) return;
    try {
      updateSettings({
        averageSpeedKmh: Number(speedInput.value),
        fuelPricePerLiter: Number(fuelInput.value),
      });
      settingsStatus.textContent = "Налаштування збережено. Вони застосовуватимуться до нових рейсів.";
    } catch (error) {
      settingsStatus.textContent = error instanceof Error ? error.message : "Не вдалося зберегти налаштування.";
    }
  };

  const handleReset = () => {
    if (window.confirm("Відновити початковий набір демо-даних? Поточні зміни буде втрачено.")) {
      try {
        restoreDemoData();
        status.textContent = "Демо-дані відновлено. Облікові записи збережено.";
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : "Не вдалося відновити демо-дані.";
      }
    }
  };

  button.addEventListener("click", handleReset);
  settingsForm.addEventListener("submit", handleSettingsSubmit);
  section.append(simulationPanel, settingsForm, button, status);
  return () => {
    button.removeEventListener("click", handleReset);
    settingsForm.removeEventListener("submit", handleSettingsSubmit);
  };
}
