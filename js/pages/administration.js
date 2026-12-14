import { mountPlaceholder } from "../core/page.js";
import { restoreDemoData } from "../core/store.js";
import { getSettings, updateSettings } from "../data/settings.js";

export function mount(container) {
  mountPlaceholder(container, "Адміністрування", "Керування користувачами та налаштуваннями системи.");

  const section = container.querySelector(".page-heading");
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
      restoreDemoData();
      status.textContent = "Демо-дані відновлено.";
    }
  };

  button.addEventListener("click", handleReset);
  settingsForm.addEventListener("submit", handleSettingsSubmit);
  section.append(settingsForm, button, status);
  return () => {
    button.removeEventListener("click", handleReset);
    settingsForm.removeEventListener("submit", handleSettingsSubmit);
  };
}
