import {
  createAccount,
  deleteAccount,
  listAccounts,
  resetAccountPassword,
  setAccountEnabled,
  requireRole,
  ROLES,
} from "../core/auth.js";
import * as drivers from "../data/drivers.js";
import { element } from "./order-ui.js";

const ROLE_LABELS = {
  admin: "Адміністратор",
  dispatcher: "Диспетчер",
  driver: "Водій",
};

function field(labelText, name, type = "text") {
  const wrapper = element("label", "form-field");
  const label = element("span", "form-field__label", labelText);
  const input = element("input", "catalog-control");
  input.name = name;
  input.type = type;
  const error = element("span", "field-error");
  error.dataset.errorFor = name;
  wrapper.append(label, input, error);
  return { wrapper, input, error };
}

function selectField(labelText, name, options) {
  const wrapper = element("label", "form-field");
  const label = element("span", "form-field__label", labelText);
  const select = element("select", "catalog-control");
  select.name = name;
  for (const [value, text] of options) {
    const option = element("option", "", text);
    option.value = value;
    select.append(option);
  }
  wrapper.append(label, select);
  return { wrapper, select };
}

export function mount(container) {
  requireRole([ROLES.admin]);
  const heading = element("section", "page-heading");
  heading.append(
    element("h1", "", "Облікові записи"),
    element("p", "", "Створення й керування доступом диспетчерів та водіїв."),
  );
  const addButton = element("button", "button button--primary catalog-add", "Створити обліковий запис");
  addButton.type = "button";
  const status = element("p", "catalog-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const errorMessage = element("p", "catalog-status catalog-status--error");
  errorMessage.setAttribute("role", "alert");
  const tableWrap = element("div", "catalog-table-wrap");
  const table = element("table", "catalog-table");
  table.append(element("caption", "", "Облікові записи системи"));
  const head = element("thead");
  const headRow = element("tr");
  for (const title of ["Логін", "Роль", "Водій", "Стан", "Дії"]) {
    const th = element("th", "", title);
    th.scope = "col";
    headRow.append(th);
  }
  head.append(headRow);
  const body = element("tbody");
  table.append(head, body);
  tableWrap.append(table);

  const dialog = element("dialog", "catalog-dialog");
  dialog.setAttribute("aria-labelledby", "user-dialog-title");
  const form = element("form", "catalog-form");
  form.noValidate = true;
  const title = element("h2", "catalog-form__title");
  title.id = "user-dialog-title";
  const formError = element("p", "form-error");
  formError.setAttribute("role", "alert");
  const username = field("Логін", "username");
  username.input.autocomplete = "username";
  username.input.minLength = 3;
  username.input.maxLength = 32;
  username.input.pattern = "[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}";
  const role = selectField("Роль", "role", [
    [ROLES.dispatcher, "Диспетчер"],
    [ROLES.driver, "Водій"],
  ]);
  const driverOptions = drivers.list().map((driver) => [driver.id, driver.name]);
  const driver = selectField("Запис водія", "driverId", driverOptions);
  const password = field("Пароль", "password", "password");
  password.input.autocomplete = "new-password";
  password.input.minLength = 12;
  const confirmation = field("Повторіть пароль", "confirmation", "password");
  confirmation.input.autocomplete = "new-password";
  confirmation.input.minLength = 12;
  const visibilityLabel = element("label", "auth-visibility");
  const visibility = element("input");
  visibility.type = "checkbox";
  visibility.addEventListener("change", () => {
    password.input.type = visibility.checked ? "text" : "password";
    confirmation.input.type = visibility.checked ? "text" : "password";
  });
  visibilityLabel.append(visibility, document.createTextNode("Показати пароль"));
  const actions = element("div", "catalog-form__actions");
  const cancel = element("button", "button button--secondary", "Скасувати");
  cancel.type = "button";
  const submit = element("button", "button button--primary", "Зберегти");
  submit.type = "submit";
  actions.append(cancel, submit);
  form.append(
    title,
    username.wrapper,
    role.wrapper,
    driver.wrapper,
    password.wrapper,
    confirmation.wrapper,
    visibilityLabel,
    formError,
    actions,
  );
  dialog.append(form);

  container.replaceChildren(heading, addButton, status, errorMessage, tableWrap, dialog);
  let editingAccountId = null;
  let currentMode = "create";

  const setStatus = (message = "", error = "") => {
    status.textContent = message;
    errorMessage.textContent = error;
  };

  const renderRows = () => {
    body.replaceChildren();
    const driverById = new Map(drivers.list().map((item) => [item.id, item]));
    for (const account of listAccounts()) {
      const row = element("tr");
      const values = [
        ["Логін", account.username],
        ["Роль", ROLE_LABELS[account.role] || account.role],
        ["Водій", account.driverId ? driverById.get(account.driverId)?.name || "Запис відсутній" : "—"],
        ["Стан", account.enabled ? "Активний" : "Вимкнений"],
      ];
      for (const [label, value] of values) {
        const cell = element("td", "", value);
        cell.dataset.label = label;
        row.append(cell);
      }
      const actionsCell = element("td");
      actionsCell.dataset.label = "Дії";
      if (account.role !== ROLES.admin) {
        const buttons = element("div", "catalog-actions");
        const toggle = element("button", "button button--secondary button--small", account.enabled ? "Вимкнути" : "Увімкнути");
        toggle.type = "button";
        toggle.addEventListener("click", () => {
          setStatus();
          try {
            setAccountEnabled(account.id, !account.enabled);
            setStatus(`Доступ для «${account.username}» ${account.enabled ? "вимкнено" : "увімкнено"}.`);
            renderRows();
          } catch (error) {
            setStatus("", error instanceof Error ? error.message : "Не вдалося змінити доступ.");
          }
        });
        const reset = element("button", "button button--secondary button--small", "Скинути пароль");
        reset.type = "button";
        reset.addEventListener("click", () => openDialog("reset", account));
        const remove = element("button", "button button--danger button--small", "Видалити");
        remove.type = "button";
        remove.addEventListener("click", () => {
          if (!window.confirm(`Видалити обліковий запис «${account.username}»?`)) return;
          setStatus();
          try {
            deleteAccount(account.id);
            setStatus(`Обліковий запис «${account.username}» видалено.`);
            renderRows();
          } catch (error) {
            setStatus("", error instanceof Error ? error.message : "Не вдалося видалити обліковий запис.");
          }
        });
        buttons.append(toggle, reset, remove);
        actionsCell.append(buttons);
      } else {
        actionsCell.textContent = "Поточний адміністратор";
      }
      row.append(actionsCell);
      body.append(row);
    }
    if (body.childElementCount === 0) {
      const row = element("tr");
      const cell = element("td", "catalog-empty", "Облікових записів ще немає.");
      cell.colSpan = 5;
      row.append(cell);
      body.append(row);
    }
  };

  function clearFormErrors() {
    formError.textContent = "";
    for (const control of [username, password, confirmation]) control.error.textContent = "";
  }

  function openDialog(mode, account = null) {
    currentMode = mode;
    editingAccountId = account?.id || null;
    clearFormErrors();
    visibility.checked = false;
    username.input.type = "text";
    password.input.type = "password";
    confirmation.input.type = "password";
    username.wrapper.hidden = mode === "reset";
    role.wrapper.hidden = mode === "reset";
    driver.wrapper.hidden = mode === "reset" || role.select.value !== ROLES.driver;
    title.textContent = mode === "reset" ? `Скидання пароля · ${account.username}` : "Новий обліковий запис";
    username.input.value = account?.username || "";
    role.select.value = ROLES.dispatcher;
    driver.select.value = driverOptions[0]?.[0] || "";
    password.input.value = "";
    confirmation.input.value = "";
    formError.textContent = "";
    dialog.showModal();
    if (mode === "create") username.input.focus();
    else password.input.focus();
  }

  role.select.addEventListener("change", () => {
    driver.wrapper.hidden = role.select.value !== ROLES.driver;
  });
  cancel.addEventListener("click", () => dialog.close());
  addButton.addEventListener("click", () => openDialog("create"));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearFormErrors();
    const passwordValue = password.input.value;
    if (passwordValue.length < 12) password.error.textContent = "Пароль має містити щонайменше 12 символів.";
    if (confirmation.input.value !== passwordValue) confirmation.error.textContent = "Паролі не збігаються.";
    if (password.error.textContent || confirmation.error.textContent) return;

    submit.disabled = true;
    setStatus();
    try {
      if (currentMode === "create") {
        if (!username.input.value.trim()) {
          username.error.textContent = "Вкажіть логін.";
          return;
        }
        await createAccount({
          username: username.input.value,
          role: role.select.value,
          password: passwordValue,
          ...(role.select.value === ROLES.driver ? { driverId: driver.select.value } : {}),
        });
        setStatus("Обліковий запис створено.");
      } else {
        await resetAccountPassword(editingAccountId, passwordValue);
        setStatus("Пароль змінено.");
      }
      dialog.close();
      renderRows();
    } catch (error) {
      formError.textContent = error instanceof Error ? error.message : "Не вдалося зберегти обліковий запис.";
    } finally {
      submit.disabled = false;
    }
  });

  renderRows();
}
