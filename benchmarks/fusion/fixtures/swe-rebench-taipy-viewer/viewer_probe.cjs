// Render the pinned component with its locked UI packages and a recorded GUI dispatch.
const fs = require("node:fs");
const path = require("node:path");
const { createRequire, Module } = require("node:module");
const [checkout, runtime, payloadFile] = process.argv.slice(2);
const dep = createRequire(path.resolve(runtime, "package.json"));
const { JSDOM } = dep("jsdom");
const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost",
  pretendToBeVisual: true,
});
for (const key of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "Element",
  "Node",
  "MouseEvent",
  "getComputedStyle",
  "MutationObserver",
]) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: dom.window[key],
  });
}
window.matchMedia = () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
});
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = dep("react");
const { createRoot } = dep("react-dom/client");
const ts = dep("typescript");
const actions = [];
const gui = {
  Context: React.createContext({
    state: { id: "viewer" },
    dispatch: (action) => actions.push(action),
  }),
  useModule: () => "fixture",
  getUpdateVar: () => undefined,
  useDynamicProperty: (value, initial, fallback) =>
    value ?? initial ?? fallback,
  useClassNames: () => "",
  getComponentClassName: () => "",
  createSendActionNameAction: (id, module, name, payload) => ({
    name,
    payload,
  }),
  createRequestUpdateAction: () => ({ name: "request" }),
  FileSelector: () => null,
};
const utils = { TableViewType: "table", getUpdateVarNames: () => [] };
const stub = () => null;
const jsonInputs = [];
const jsonViewer = dep("@textea/json-viewer").JsonViewer;
const local = {
  "taipy-gui": gui,
  "./utils": utils,
  "./utils/types": { NodeType: {} },
  "./icons": {},
  "./utils/hooks": { useUniqueId: () => "fixture" },
  "./CoreSelector": stub,
  "./PropertiesEditor": stub,
  "./DataNodeChart": stub,
  "./DataNodeTable": () => React.createElement("span", null, "fixture-table"),
  "@textea/json-viewer": {
    JsonViewer: (props) => {
      jsonInputs.push(props.value);
      return React.createElement(jsonViewer, props);
    },
  },
};
const filename = path.resolve(
  checkout,
  "frontend/taipy/src/DataNodeViewer.tsx",
);
const source = fs.readFileSync(filename, "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.React,
    esModuleInterop: true,
  },
  reportDiagnostics: true,
});
if (compiled.diagnostics.length) throw new Error("TSX did not compile");
const mod = new Module(filename);
mod.filename = filename;
mod.require = (id) => (Object.hasOwn(local, id) ? local[id] : dep(id));
mod._compile(compiled.outputText, filename);
const Viewer = mod.exports.default;

async function renderCase(test) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const dataNode = [
    "node",
    test.storage === "json" ? "json" : "in_memory",
    "node",
    "",
    "",
    "fixture",
    "",
    "",
    -1,
    test.payload,
    false,
    "",
    "",
    "",
    true,
    "",
    "",
  ];
  try {
    actions.length = 0;
    jsonInputs.length = 0;
    await React.act(async () =>
      root.render(
        React.createElement(Viewer, {
          dataNode,
          id: "fixture",
          showData: true,
          showHistory: false,
          showProperties: false,
          showCustomProperties: false,
          showOwner: false,
          active: true,
          onLock: "lock",
        }),
      ),
    );
    const panel = host.querySelector("[role=tabpanel][id$='-data']");
    if (!panel || panel.hidden) throw new Error("data panel not rendered");
    const field = panel.querySelector("[data-focus='data-value']");
    const checkbox = panel.querySelector("input[type=checkbox]");
    const result = {
      id: test.id,
      text: panel.textContent.trim(),
      checkbox: checkbox?.checked ?? null,
      jsonValues: jsonInputs.slice(-1),
      valueField: Boolean(field),
      lock: false,
    };
    if (field)
      await React.act(async () =>
        field.dispatchEvent(new MouseEvent("click", { bubbles: true })),
      );
    result.lock = actions.some(
      (a) => a?.name === "lock" && a.payload.lock === true,
    );
    return result;
  } finally {
    await React.act(async () => root.unmount());
    host.remove();
  }
}

(async () => {
  const results = [];
  for (const c of JSON.parse(fs.readFileSync(payloadFile, "utf8")))
    results.push(await renderCase(c));
  process.stdout.write(JSON.stringify(results) + "\n");
  dom.window.close();
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
  dom.window.close();
});
