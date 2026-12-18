// Parse inertly. Only native controls and their submission attributes enter the form.
const fields = PAYLOAD;
const form = document.createElement("form");
const controls = {};
const allowed = new Set(["id", "name", "type", "value", "disabled", "formaction", "required"]);
for (const [name, html] of Object.entries(fields)) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const original = template.content.firstElementChild;
  if (!original || !["BUTTON", "INPUT"].includes(original.tagName) ||
      template.content.childElementCount !== 1 || original.childElementCount ||
      Array.from(template.content.childNodes).some(n => n !== original && n.textContent.trim()) ||
      Array.from(original.attributes).some(attr => !allowed.has(attr.name))) continue;
  const control = document.createElement(original.tagName.toLowerCase());
  for (const attr of ["name", "type", "value", "disabled", "formaction"]) {
    if (original.hasAttribute(attr)) control.setAttribute(attr, original.getAttribute(attr));
  }
  control.textContent = original.textContent;
  form.append(control);
  controls[name] = control;
}
const output = {};
for (const [name, el] of Object.entries(controls)) {
  const active = el.type === "submit" && !el.disabled;
  output[name] = {
    tag: el.tagName, type: el.type, label: el.textContent, action: el.getAttribute("formaction"),
    pairs: active ? Array.from(new FormData(form, el).entries()) : []
  };
}
document.querySelector("pre").textContent = JSON.stringify(output);
