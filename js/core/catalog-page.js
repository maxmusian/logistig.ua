const collator = new Intl.Collator("uk", { numeric: true, sensitivity: "base" });
let catalogSequence = 0;

function createElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function appendOptions(select, options, selectedValue = "") {
  select.replaceChildren();
  for (const optionData of options) {
    const option = createElement("option", "", optionData.label);
    option.value = optionData.value;
    option.selected = optionData.value === selectedValue;
    select.append(option);
  }
}

function recordMatchesSearch(record, fields, searchTerm) {
  if (!searchTerm) return true;
  const searchableText = fields
    .map((field) => {
      const value = typeof field === "function" ? field(record) : record[field];
      return Array.isArray(value) ? value.join(" ") : value;
    })
    .filter((value) => value !== null && value !== undefined)
    .join(" ")
    .toLocaleLowerCase("uk");
  return searchableText.includes(searchTerm);
}

function recordMatchesFilters(record, filters, selectedFilters) {
  return filters.every(({ key }) => {
    const selected = selectedFilters[key];
    if (!selected) return true;
    const value = record[key];
    return Array.isArray(value) ? value.includes(selected) : String(value) === selected;
  });
}

function displayValue(column, record) {
  const value = column.format ? column.format(record) : record[column.key];
  return value === null || value === undefined ? "—" : String(value);
}

function makeSearchControl(searchLabel, onInput) {
  const wrapper = createElement("label", "catalog-search");
  wrapper.append(createElement("span", "", searchLabel));
  const input = createElement("input", "catalog-control");
  input.type = "search";
  input.autocomplete = "off";
  input.setAttribute("aria-label", searchLabel);
  input.addEventListener("input", onInput);
  wrapper.append(input);
  return { wrapper, input };
}

function buildFormField(field, id, initialValue) {
  const wrapper = createElement("div", "form-field");
  const controlId = `${id}-${field.key}`;
  const label = createElement("label", "form-field__label", field.label);
  label.htmlFor = controlId;

  let control;
  if (field.type === "select" || field.type === "multiselect") {
    control = createElement("select", "catalog-control");
    control.multiple = field.type === "multiselect";
    if (!control.multiple) {
      const placeholder = createElement("option", "", "Оберіть значення");
      placeholder.value = "";
      placeholder.selected = initialValue === undefined || initialValue === null || initialValue === "";
      control.append(placeholder);
    }
    for (const optionData of field.options) {
      const option = createElement("option", "", optionData.label);
      option.value = optionData.value;
      option.selected = Array.isArray(initialValue)
        ? initialValue.includes(optionData.value)
        : optionData.value === initialValue;
      control.append(option);
    }
  } else if (field.type === "textarea") {
    control = createElement("textarea", "catalog-control");
    control.value = initialValue || "";
  } else {
    control = createElement("input", "catalog-control");
    control.type = field.type || "text";
    if (initialValue !== undefined && initialValue !== null) {
      control.value = String(initialValue);
    }
  }

  control.id = controlId;
  control.name = field.key;
  control.required = field.required !== false;
  if (field.min !== undefined) control.min = String(field.min);
  if (field.max !== undefined) control.max = String(field.max);
  if (field.step !== undefined) control.step = String(field.step);
  if (field.maxLength !== undefined) control.maxLength = field.maxLength;
  if (field.pattern) control.pattern = field.pattern;
  if (field.type === "multiselect") {
    control.setAttribute("aria-describedby", `${controlId}-hint`);
  }

  const hint = createElement("small", "field-hint", field.hint || "");
  hint.id = `${controlId}-hint`;
  const error = createElement("small", "field-error");
  error.id = `${controlId}-error`;
  control.setAttribute("aria-describedby", `${hint.id} ${error.id}`);
  wrapper.append(label, control, hint, error);
  return { wrapper, control, error };
}

export function mountCatalog(container, config) {
  catalogSequence += 1;
  const catalogId = `catalog-${catalogSequence}`;
  const section = createElement("section", "catalog-section");
  const heading = createElement(config.headingLevel || "h1", "catalog-heading", config.title);
  section.append(heading);
  if (config.description) {
    section.append(createElement("p", "catalog-description", config.description));
  }

  const toolbar = createElement("div", "catalog-toolbar");
  const tableRegion = createElement("div", "catalog-table-region");
  const status = createElement("p", "catalog-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const dialog = createElement("dialog", "catalog-dialog");
  dialog.setAttribute("aria-labelledby", `${catalogId}-dialog-title`);
  const form = createElement("form", "catalog-form");
  form.noValidate = true;
  const formTitle = createElement("h2", "catalog-form__title");
  formTitle.id = `${catalogId}-dialog-title`;
  const formError = createElement("p", "form-error");
  formError.setAttribute("role", "alert");
  const fieldsContainer = createElement("div", "catalog-form__fields");
  const formActions = createElement("div", "catalog-form__actions");
  const cancelButton = createElement("button", "button button--secondary", "Скасувати");
  cancelButton.type = "button";
  const saveButton = createElement("button", "button button--primary", "Зберегти");
  saveButton.type = "submit";
  formActions.append(cancelButton, saveButton);
  form.append(formTitle, formError, fieldsContainer, formActions);
  dialog.append(form);

  const searchHandler = () => {
    currentPage = 1;
    renderRows();
  };
  const search = makeSearchControl(config.searchLabel || "Пошук", searchHandler);
  toolbar.append(search.wrapper);

  const filterControls = new Map();
  const filterHandlers = new Map();
  for (const filter of config.filters || []) {
    const label = createElement("label", "catalog-filter");
    label.append(createElement("span", "", filter.label));
    const select = createElement("select", "catalog-control");
    const blankOption = { value: "", label: "Усі" };
    const options = typeof filter.options === "function" ? filter.options() : filter.options;
    appendOptions(select, [blankOption, ...options]);
    label.append(select);
    toolbar.append(label);
    filterControls.set(filter.key, select);
    const filterHandler = () => {
      selectedFilters[filter.key] = select.value;
      currentPage = 1;
      renderRows();
    };
    filterHandlers.set(select, filterHandler);
    select.addEventListener("change", filterHandler);
  }

  const addButton = createElement("button", "button button--primary catalog-add", `Додати: ${config.singular}`);
  addButton.type = "button";
  toolbar.append(addButton);

  const tableWrap = createElement("div", "catalog-table-wrap");
  const table = createElement("table", "catalog-table");
  const caption = createElement("caption", "", `${config.title} — список записів`);
  const tableHead = createElement("thead");
  const headerRow = createElement("tr");
  const sortableHeaders = new Map();

  for (const column of config.columns) {
    const header = createElement("th");
    header.scope = "col";
    header.setAttribute("aria-sort", "none");
    const sortButton = createElement("button", "catalog-sort", `${column.label} ↕`);
    sortButton.type = "button";
    sortButton.addEventListener("click", () => {
      if (sortKey === column.key) {
        sortDirection = sortDirection === "asc" ? "desc" : "asc";
      } else {
        sortKey = column.key;
        sortDirection = "asc";
      }
      renderRows();
    });
    header.append(sortButton);
    headerRow.append(header);
    sortableHeaders.set(column.key, { header, sortButton });
  }

  const actionHeader = createElement("th", "", "Дії");
  actionHeader.scope = "col";
  headerRow.append(actionHeader);
  tableHead.append(headerRow);
  const tableBody = createElement("tbody");
  table.append(caption, tableHead, tableBody);
  tableWrap.append(table);

  const pagination = createElement("div", "catalog-pagination");
  const pageInfo = createElement("p", "catalog-page-info");
  const previousButton = createElement("button", "button button--secondary", "Попередня");
  previousButton.type = "button";
  previousButton.addEventListener("click", () => {
    currentPage -= 1;
    renderRows();
  });
  const nextButton = createElement("button", "button button--secondary", "Наступна");
  nextButton.type = "button";
  nextButton.addEventListener("click", () => {
    currentPage += 1;
    renderRows();
  });
  pagination.append(pageInfo, previousButton, nextButton);
  tableRegion.append(tableWrap, pagination);
  section.append(toolbar, status, tableRegion, dialog);
  container.replaceChildren(section);

  const selectedFilters = {};
  const fieldControls = new Map();
  const fieldErrors = new Map();
  let currentPage = 1;
  let pageSize = 6;
  let sortKey = config.columns[0].key;
  let sortDirection = "asc";
  let editingId = null;

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("catalog-status--error", isError);
  }

  function refreshFilterOptions() {
    for (const filter of config.filters || []) {
      if (typeof filter.options !== "function") continue;
      const select = filterControls.get(filter.key);
      const selectedValue = select.value;
      const options = filter.options();
      appendOptions(select, [{ value: "", label: "Усі" }, ...options], selectedValue);
      selectedFilters[filter.key] = select.value;
    }
  }

  function getVisibleRecords() {
    const searchTerm = search.input.value.trim().toLocaleLowerCase("uk");
    const records = config.service.list().filter((record) => (
      recordMatchesSearch(record, config.searchFields, searchTerm)
      && recordMatchesFilters(record, config.filters || [], selectedFilters)
    ));
    const direction = sortDirection === "asc" ? 1 : -1;
    const column = config.columns.find((item) => item.key === sortKey);
    records.sort((left, right) => {
      const leftValue = column?.sortValue ? column.sortValue(left) : left[sortKey];
      const rightValue = column?.sortValue ? column.sortValue(right) : right[sortKey];
      if (typeof leftValue === "number" && typeof rightValue === "number") {
        return (leftValue - rightValue) * direction;
      }
      return collator.compare(String(leftValue ?? ""), String(rightValue ?? "")) * direction;
    });
    return records;
  }

  function makeActionButton(action, label, record) {
    const button = createElement("button", `button button--${action === "delete" ? "danger" : "secondary"} button--small`, label);
    button.type = "button";
    button.dataset.action = action;
    button.dataset.recordId = record.id;
    button.setAttribute("aria-label", `${label}: ${config.recordLabel(record)}`);
    return button;
  }

  function renderRows() {
    const records = getVisibleRecords();
    const pageCount = Math.max(1, Math.ceil(records.length / pageSize));
    currentPage = Math.min(Math.max(currentPage, 1), pageCount);
    const startIndex = (currentPage - 1) * pageSize;
    const pageRecords = records.slice(startIndex, startIndex + pageSize);
    tableBody.replaceChildren();

    if (pageRecords.length === 0) {
      const row = createElement("tr");
      const cell = createElement("td", "catalog-empty", "Записів не знайдено.");
      cell.colSpan = config.columns.length + 1;
      row.append(cell);
      tableBody.append(row);
    } else {
      for (const record of pageRecords) {
        const row = createElement("tr");
        for (const column of config.columns) {
          const cell = createElement("td");
          cell.dataset.label = column.label;
          if (column.badge) {
            const badgeData = column.badge(record);
            const badge = createElement("span", `catalog-badge ${badgeData.className}`, badgeData.label);
            cell.append(badge);
          } else {
            cell.textContent = displayValue(column, record);
          }
          row.append(cell);
        }

        const actions = createElement("td", "catalog-actions");
        actions.dataset.label = "Дії";
        actions.append(
          makeActionButton("edit", "Редагувати", record),
          makeActionButton("delete", "Видалити", record),
        );
        row.append(actions);
        tableBody.append(row);
      }
    }

    for (const [key, { header, sortButton }] of sortableHeaders) {
      const isActive = key === sortKey;
      header.setAttribute("aria-sort", isActive ? (sortDirection === "asc" ? "ascending" : "descending") : "none");
      sortButton.textContent = `${config.columns.find((column) => column.key === key).label} ${isActive ? (sortDirection === "asc" ? "↑" : "↓") : "↕"}`;
    }

    const firstItem = records.length === 0 ? 0 : startIndex + 1;
    const lastItem = Math.min(startIndex + pageSize, records.length);
    pageInfo.textContent = `Показано ${firstItem}–${lastItem} із ${records.length}. Сторінка ${currentPage} із ${pageCount}.`;
    previousButton.disabled = currentPage <= 1;
    nextButton.disabled = currentPage >= pageCount;
  }

  function clearFormErrors() {
    formError.textContent = "";
    for (const [key, control] of fieldControls) {
      control.removeAttribute("aria-invalid");
      fieldErrors.get(key).textContent = "";
    }
  }

  function showFormError(error) {
    formError.textContent = error.message;
    const fieldName = error.message.match(/«([^»]+)»/)?.[1];
    const control = fieldControls.get(fieldName);
    if (control) {
      control.setAttribute("aria-invalid", "true");
      fieldErrors.get(fieldName).textContent = error.message;
      control.focus();
    }
  }

  function openForm(record = null) {
    editingId = record?.id || null;
    clearFormErrors();
    formTitle.textContent = editingId ? `Редагувати: ${config.singular}` : `Додати: ${config.singular}`;
    fieldsContainer.replaceChildren();
    fieldControls.clear();
    fieldErrors.clear();

    for (const field of config.fields) {
      const initialValue = record ? record[field.key] : field.defaultValue;
      const builtField = buildFormField(field, catalogId, initialValue);
      fieldsContainer.append(builtField.wrapper);
      fieldControls.set(field.key, builtField.control);
      fieldErrors.set(field.key, builtField.error);
      builtField.control.addEventListener("input", handleFormInput);
    }

    dialog.showModal();
    fieldControls.get(config.fields[0].key)?.focus();
  }

  function readFormValues() {
    const values = {};
    for (const field of config.fields) {
      const control = fieldControls.get(field.key);
      if (field.type === "multiselect") {
        values[field.key] = [...control.selectedOptions].map((option) => option.value);
      } else if (field.type === "number") {
        values[field.key] = control.valueAsNumber;
      } else {
        values[field.key] = control.value.trim();
      }
    }
    return values;
  }

  function handleSubmit(event) {
    event.preventDefault();
    clearFormErrors();
    if (!form.reportValidity()) return;

    try {
      const values = readFormValues();
      if (editingId) {
        config.service.update(editingId, values);
        setStatus(`${config.singular} оновлено.`);
      } else {
        config.service.create(values);
        setStatus(`${config.singular} додано.`);
      }
      dialog.close();
      currentPage = 1;
      refreshFilterOptions();
      renderRows();
    } catch (error) {
      showFormError(error);
    }
  }

  function handleTableAction(event) {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const record = config.service.get(button.dataset.recordId);
    if (!record) {
      setStatus("Запис більше не доступний. Оновіть список.", true);
      renderRows();
      return;
    }

    if (button.dataset.action === "edit") {
      openForm(record);
      return;
    }

    if (!window.confirm(`Видалити запис «${config.recordLabel(record)}»?`)) return;
    try {
      config.service.remove(record.id);
      setStatus(`${config.singular} видалено.`);
      refreshFilterOptions();
      renderRows();
    } catch (error) {
      setStatus(`Не вдалося видалити: ${error.message}`, true);
    }
  }

  const handleCancel = () => dialog.close();
  const handleAdd = () => openForm();
  function handleFormInput(event) {
    const key = event.currentTarget.name;
    event.currentTarget.removeAttribute("aria-invalid");
    fieldErrors.get(key).textContent = "";
    formError.textContent = "";
  }

  addButton.addEventListener("click", handleAdd);
  cancelButton.addEventListener("click", handleCancel);
  form.addEventListener("submit", handleSubmit);
  tableBody.addEventListener("click", handleTableAction);
  refreshFilterOptions();
  renderRows();
  return () => {
    if (dialog.open) dialog.close();
    addButton.removeEventListener("click", handleAdd);
    cancelButton.removeEventListener("click", handleCancel);
    form.removeEventListener("submit", handleSubmit);
    tableBody.removeEventListener("click", handleTableAction);
    search.input.removeEventListener("input", searchHandler);
    for (const [select, handler] of filterHandlers) select.removeEventListener("change", handler);
    for (const control of fieldControls.values()) control.removeEventListener("input", handleFormInput);
  };
}
