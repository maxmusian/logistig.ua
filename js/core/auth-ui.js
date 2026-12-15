import {
  getSession,
  hasAccounts,
  login,
  logout,
  setupAdministrator,
  startSessionMonitoring,
  subscribeToAuth,
} from "./auth.js";

function node(tag, className = "", text = "") {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function makeField({ label, type, name, autocomplete, minLength }) {
  const wrapper = node("div", "auth-field");
  const controlId = `auth-${name}`;
  const input = node("input", "catalog-control");
  input.id = controlId;
  input.name = name;
  input.type = type;
  input.autocomplete = autocomplete;
  input.required = true;
  if (minLength) input.minLength = minLength;
  const caption = node("label", "form-field__label", label);
  caption.htmlFor = controlId;
  const error = node("span", "field-error");
  error.id = `${controlId}-error`;
  input.setAttribute("aria-describedby", error.id);
  wrapper.append(caption, input, error);
  return { wrapper, input, error };
}

function makeVisibilityToggle(passwordInputs) {
  const label = node("label", "auth-visibility");
  const checkbox = node("input");
  checkbox.type = "checkbox";
  checkbox.addEventListener("change", () => {
    for (const input of passwordInputs) input.type = checkbox.checked ? "text" : "password";
  });
  label.append(checkbox, document.createTextNode("Показати пароль"));
  return label;
}

export function initAuthControls(button, status, onAuthChange) {
  const dialog = node("dialog", "auth-dialog");
  dialog.id = "auth-dialog";
  dialog.setAttribute("aria-labelledby", "auth-dialog-title");
  const loginError = node("p", "form-error auth-message");
  loginError.setAttribute("role", "alert");
  loginError.setAttribute("aria-live", "assertive");
  document.body.append(dialog);

  const roleLabels = {
    admin: "Адміністратор",
    dispatcher: "Диспетчер",
    driver: "Водій",
  };
  let unsubscribe = () => {};
  const updateButton = () => {
    const session = getSession();
    button.textContent = session ? "Вийти" : "Увійти";
    button.title = session ? `Вийти з облікового запису ${session.username}` : "Увійти до системи";
    status.textContent = session
      ? `${session.username} · ${roleLabels[session.role] || "Користувач"}`
      : "Гість · не авторизовано";
    status.classList.toggle("auth-status--signed-in", Boolean(session));
    if (session) {
      button.removeAttribute("aria-haspopup");
      button.removeAttribute("aria-controls");
    } else {
      button.setAttribute("aria-haspopup", "dialog");
      button.setAttribute("aria-controls", "auth-dialog");
    }
  };

  const closeDialog = () => {
    if (dialog.open) dialog.close();
  };

  const buildDialog = (mode, notice = "") => {
    loginError.textContent = notice;
    const title = node("h2", "auth-dialog__title", mode === "setup" ? "Створення адміністратора" : "Вхід до системи");
    title.id = "auth-dialog-title";
    const description = node(
      "p",
      "auth-dialog__description",
      mode === "setup"
        ? "Створіть перший обліковий запис адміністратора. Пароль не можна відновити без входу."
        : "Увійдіть за обліковим записом диспетчера, водія або адміністратора.",
    );
    const form = node("form", "auth-form");
    form.noValidate = true;
    form.append(title, description);
    const close = node("button", "button button--secondary auth-dialog__close", "Закрити");
    close.type = "button";
    close.addEventListener("click", closeDialog);
    form.append(close);

    const username = makeField({
      label: "Логін",
      type: "text",
      name: "username",
      autocomplete: mode === "setup" ? "username" : "username",
    });
    username.input.autocapitalize = "none";
    username.input.spellcheck = false;
    const password = makeField({
      label: "Пароль",
      type: "password",
      name: "password",
      autocomplete: mode === "setup" ? "new-password" : "current-password",
      minLength: mode === "setup" ? 12 : undefined,
    });
    form.append(username.wrapper, password.wrapper);

    let confirmation = null;
    const passwordInputs = [password.input];
    if (mode === "setup") {
      confirmation = makeField({
        label: "Повторіть пароль",
        type: "password",
        name: "confirm-password",
        autocomplete: "new-password",
        minLength: 12,
      });
      passwordInputs.push(confirmation.input);
      form.append(confirmation.wrapper);
    }
    form.append(makeVisibilityToggle(passwordInputs), loginError);

    const submit = node("button", "button button--primary auth-submit", mode === "setup" ? "Створити адміністратора" : "Увійти");
    submit.type = "submit";
    form.append(submit);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      loginError.textContent = "";
      username.error.textContent = "";
      password.error.textContent = "";
      if (confirmation) confirmation.error.textContent = "";

      const userValue = username.input.value.trim();
      const passwordValue = password.input.value;
      if (!userValue) username.error.textContent = "Вкажіть логін.";
      if (!passwordValue) password.error.textContent = "Вкажіть пароль.";
      if (mode === "setup" && passwordValue.length < 12) {
        password.error.textContent = "Пароль має містити щонайменше 12 символів.";
      }
      if (confirmation && confirmation.input.value !== passwordValue) {
        confirmation.error.textContent = "Паролі не збігаються.";
      }
      if (!userValue || !passwordValue || password.error.textContent || confirmation?.error.textContent) return;

      submit.disabled = true;
      try {
        if (mode === "setup") {
          await setupAdministrator(userValue, passwordValue);
        }
        await login(userValue, passwordValue);
        dialog.close();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Не вдалося виконати вхід.";
        if (mode === "setup" && hasAccounts()) {
          buildDialog("login", message);
        } else {
          loginError.textContent = message;
        }
      } finally {
        submit.disabled = false;
      }
    });

    dialog.replaceChildren(form);
    if (!dialog.open) dialog.showModal();
    username.input.focus();
  };

  button.addEventListener("click", () => {
    if (getSession()) {
      logout();
      return;
    }
    buildDialog(hasAccounts() ? "login" : "setup");
  });

  unsubscribe = subscribeToAuth((event) => {
    updateButton();
    if (event === "session-expired") {
      buildDialog("login", "Сесія завершилася через бездіяльність. Увійдіть знову або закрийте це вікно.");
    }
    if (typeof onAuthChange === "function") onAuthChange(event);
  });

  updateButton();
  const stopMonitoring = startSessionMonitoring();

  return () => {
    unsubscribe();
    window.clearInterval(stopMonitoring);
    dialog.remove();
  };
}
