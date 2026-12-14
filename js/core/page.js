export function mountPlaceholder(container, title, description) {
  const section = document.createElement("section");
  section.className = "page-heading";

  const heading = document.createElement("h1");
  heading.textContent = title;

  const summary = document.createElement("p");
  summary.textContent = description;

  section.append(heading, summary);
  container.replaceChildren(section);
}
