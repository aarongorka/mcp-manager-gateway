import { oauthFields } from "./oauth-fields.js";
import {
  el,
  api,
  button,
  toast,
  errorText,
  field,
  selectField,
  check,
  jsonField,
  dialog,
  formDialog,
  detail,
  pretty,
  jobDialog,
  loading,
  empty,
  badge,
  renderFullJson,
} from "./core.js";
import { capabilityBrowser } from "./capability-browser.js";
export { mcpImport } from "./importer.js";
const transportOptions = [
  ["stdio", "Local process · stdio"],
  ["streamable-http", "Streamable HTTP"],
  ["sse", "Server-Sent Events"],
  ["rest", "REST to MCP"],
];
export const isolationOptions = (transport) =>
  transport === "stdio"
    ? [
        ["service", "Shared service"],
        ["user", "Isolated per user"],
        ["session", "Isolated per session"],
      ]
    : [
        ["service", "Shared service"],
        ["user", "Isolated per user"],
      ];
export const normalizeIsolation = (transport, isolation) =>
  transport !== "stdio" && isolation === "session" ? "user" : isolation;
const restExample = {
  name: "get_item",
  description: "Query item",
  inputSchema: {
    type: "object",
    properties: { id: { type: "string", description: "Item ID" } },
    required: ["id"],
  },
  request: {
    method: "GET",
    url: "https://api.example.com/items/{id}",
    headers: {},
    query: {},
  },
  response: { type: "json", pointer: "/data", mapping: {} },
};
const editorSecretKeys = new Set([
  "authorization",
  "password",
  "current_password",
  "secret",
  "secret_key",
  "token",
  "access_token",
  "refresh_token",
  "client_secret",
  "registration_access_token",
  "id_token",
  "code_verifier",
  "cookie",
  "database_url",
  "api_key",
  "value",
]);
export function maskEditorSecrets(value, parent = "") {
  if (Array.isArray(value))
    return value.map((item) => maskEditorSecrets(item, parent));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        (editorSecretKeys.has(key.toLowerCase()) ||
          ["env", "headers", "env_headers"].includes(parent)) &&
        item
          ? "[REDACTED]"
          : maskEditorSecrets(item, key.toLowerCase()),
      ]),
    );
  return value;
}
function mergeEditorSecrets(current, revealed) {
  if (current === "[REDACTED]") return structuredClone(revealed);
  if (Array.isArray(current))
    return current.map((item, index) =>
      mergeEditorSecrets(item, revealed?.[index]),
    );
  if (current && typeof current === "object")
    return Object.fromEntries(
      Object.entries(current).map(([key, item]) => [
        key,
        mergeEditorSecrets(item, revealed?.[key]),
      ]),
    );
  return current;
}
function proposalEditorModel(full) {
  const payload = structuredClone(full.payload);
  payload.slug = payload.slug || "";
  if (payload.config?.auth?.type === "oauth" && full.config_isolation)
    payload.config.auth.config_isolation = full.config_isolation;
  return {
    ...payload,
    mode: full.mode || "lazy",
    isolation: full.isolation || "service",
    config_isolation: full.config_isolation ?? null,
  };
}
export async function mcpEditor(row, refresh = () => {}, options = {}) {
  const proposal = options.proposal === true,
    resource = proposal
      ? "/mcp-proposals/" + row.id
      : row
        ? "/mcps/" + row.id
        : "/mcps",
    load = async (reveal) => {
      const data = await api(resource + (reveal ? "?reveal=true" : ""));
      return proposal ? proposalEditorModel(data) : data;
    };
  let model = row
    ? await load(false)
    : {
        name: "",
        slug: "",
        description: "",
        tags: [],
        transport: "stdio",
        mode: "lazy",
        isolation: "service",
        config: {
          command: "",
          args: [],
          env: {},
          startup_timeout: 30,
          call_timeout: 60,
          stop_timeout: 10,
          queue_timeout: 30,
          concurrency: 1,
          idle_seconds: 86400,
        },
      };
  model = structuredClone(model);
  let mode = "form",
    readForm = () => model;
  const drafts = new Map();
  let secretsVisible = false,
    secretDraft = null;
  const body = el("div", { class: "stack" }),
    formArea = el("div", { class: "stack" }),
    json = jsonField(
      "Full configuration (JSON)",
      model,
      "The form and JSON share the same configuration; extension fields not shown in the form are preserved.",
    );
  json.node.hidden = true;
  const err = el("div", { class: "error", hidden: true, role: "alert" });
  function build() {
    formArea.replaceChildren();
    const name = field("Service name", model.name),
      slug = field(
        "Service slug",
        model.slug,
        "text",
        "Leave blank to have the server generate one; use letters, digits and hyphens.",
      ),
      description = field(
        "Description (recommended)",
        model.description || "",
        "text",
        "Used by agents to judge the service purpose in the top-level index; if left blank, the gateway generates a temporary summary from discovered tools.",
      ),
      tags = field(
        "Tags",
        (model.tags || []).join(", "),
        "text",
        "Separate with commas.",
      ),
      transport = selectField("Transport", model.transport, transportOptions),
      policy = selectField("Start policy", model.mode, [
        ["lazy", "Start on demand"],
        ["eager", "Always running"],
        ["disabled", "Disabled"],
      ]),
      isolation = selectField(
        "Instance isolation",
        normalizeIsolation(model.transport, model.isolation),
        isolationOptions(model.transport),
      );
    name.input.required = true;
    slug.input.disabled = !!row && !proposal;
    if (row && !proposal)
      slug.node.querySelector("small").textContent =
        "The service slug is used for stable tool routing and cannot be changed after creation.";
    const base = el(
        "div",
        { class: "form-grid" },
        name.node,
        slug.node,
        description.node,
        tags.node,
        transport.node,
        policy.node,
        isolation.node,
      ),
      section = el("div", { class: "stack" });
    formArea.append(base, section);
    let readConfig = () => model.config;
    function configForm() {
      section.replaceChildren();
      const c = model.config || {},
        parts = [];
      let specific = () => ({});
      if (transport.input.value === "stdio") {
        const command = field(
            "Executable command",
            c.command || "",
            "text",
            "For example uv, node or the absolute path of an executable.",
          ),
          args = jsonField(
            "Command arguments",
            c.args || [],
            'JSON string array, for example ["run", "server.py"]',
          ),
          env = jsonField(
            "Environment variables",
            c.env || {},
            "Key-value object. Secret values are shown as [REDACTED] after saving.",
          ),
          cwd = field("Working directory", c.cwd || ""),
          encoding = field("Output encoding", c.encoding || "utf-8");
        command.input.required = true;
        parts.push(
          command.node,
          args.node,
          env.node,
          el("div", { class: "form-grid" }, cwd.node, encoding.node),
        );
        specific = () => {
          const a = args.value(),
            e = env.value();
          if (!Array.isArray(a) || !a.every((x) => typeof x === "string"))
            throw new Error("Command arguments must be an array of strings");
          if (!e || Array.isArray(e) || typeof e !== "object")
            throw new Error("Environment variables must be an object");
          return {
            command: command.input.value,
            args: a,
            env: e,
            cwd: cwd.input.value || null,
            encoding: encoding.input.value,
          };
        };
      } else if (transport.input.value === "rest") {
        const health = field(
          "Health check URL (optional)",
          c.healthcheck_url || "",
          "url",
          "If provided, this address is checked with GET; if left blank, a HEAD request is sent to the tool address to check connectivity. Tools with URL parameters must have a fixed health check address.",
        );
        parts.push(health.node);
        const list = el("div", { class: "stack" });
        let tools = structuredClone(c.tools || []);
        const draw = () => {
          list.replaceChildren(
            ...tools.map((t, i) =>
              el(
                "div",
                { class: "card" },
                el(
                  "div",
                  { class: "actions" },
                  el("strong", {}, t.name || "Unnamed tool"),
                  badge(t.request?.method || "GET"),
                  el("span", { class: "muted" }, t.request?.url || ""),
                  button("Edit mapping", () =>
                    restTool(t, (value) => {
                      tools[i] = value;
                      draw();
                    }),
                  ),
                  button(
                    "Delete tool",
                    () => {
                      tools.splice(i, 1);
                      draw();
                    },
                    "danger",
                  ),
                ),
              ),
            ),
          );
          if (!tools.length)
            list.append(
              empty(
                "No REST tools configured yet; add one to edit its request and response mapping.",
              ),
            );
        };
        draw();
        parts.push(
          el(
            "p",
            { class: "notice" },
            "Each REST tool independently defines its input schema, HTTP request and response mapping. Use {id} to reference input parameters; {user.id} is supported. Full placeholders preserve the JSON value type, and URL parameters are encoded automatically.",
          ),
          list,
          button("Add REST tool", () =>
            restTool(structuredClone(restExample), (value) => {
              tools.push(value);
              draw();
            }),
          ),
        );
        specific = () => ({
          tools,
          healthcheck_url: health.input.value || null,
        });
      } else {
        const url = field("Service URL", c.url || "", "url"),
          headers = jsonField("Request headers", c.headers || {}),
          tls = check("Verify TLS certificate", c.verify_tls !== false);
        url.input.required = true;
        const authType = selectField(
            "Authentication method",
            c.auth?.type || "none",
            [
              ["none", "No authentication"],
              ["bearer", "Bearer Token"],
              ["basic", "Basic username and password"],
              ["api_key", "API Key"],
              ["oauth", "OAuth 2.0"],
            ],
          ),
          authBox = el("div", { class: "form-grid" });
        let authFields = {},
          oauthForm = null,
          authBase = structuredClone(c.auth || {});
        const authDrafts = new Map();
        const readAuth = () => {
          const a = oauthForm
            ? oauthForm.value(false)
            : { ...authBase, type: authType.input.value };
          for (const [k, f] of Object.entries(authFields)) a[k] = f.input.value;
          if (a.type === "oauth" && !a.config_isolation)
            delete a.config_isolation;
          return a;
        };
        const drawAuth = () => {
          authFields = {};
          oauthForm = null;
          authBox.replaceChildren();
          if (authType.input.value === "oauth") {
            oauthForm = oauthFields(authBase, { secretsVisible });
            authBox.append(oauthForm.node);
            const personal = isolation.input.value === "user",
              choices = proposal
                ? [
                    ["", "Not set (defaults to shared after approval)"],
                    ["shared", "Shared configuration"],
                    ["user", "Per-user configuration"],
                  ]
                : [
                    ["shared", "Shared configuration"],
                    ["user", "Per-user configuration"],
                  ],
              selected = proposal
                ? (authBase.config_isolation ?? "")
                : personal
                  ? authBase.config_isolation || "shared"
                  : "shared",
              f = selectField(
                "OAuth configuration isolation",
                selected,
                choices,
              );
            f.input.disabled = !personal && !proposal;
            authFields.config_isolation = f;
            authBox.append(
              f.node,
              el(
                "p",
                { class: "muted" },
                personal
                  ? "Shared configuration is maintained by administrators; per-user configuration is entered by each user in their profile."
                  : "Leave blank or use shared configuration when the service is shared; per-user configuration only applies to per-user isolation.",
              ),
            );
          } else {
            const defs = {
              none: [],
              bearer: [["token", "Bearer Token"]],
              basic: [
                ["username", "Username"],
                ["password", "Password"],
              ],
              api_key: [
                ["header", "Header name (e.g. X-API-Key)"],
                ["value", "API Key"],
              ],
            };
            for (const [k, l] of defs[authType.input.value]) {
              const f = field(
                l,
                authBase[k] || "",
                /password|token$|^value$/.test(k) && !secretsVisible
                  ? "password"
                  : "text",
              );
              authFields[k] = f;
              authBox.append(f.node);
            }
          }
        };
        authType.input.onchange = () => {
          const chosen = authType.input.value;
          authType.input.value = authBase.type || "none";
          authDrafts.set(authType.input.value, readAuth());
          authType.input.value = chosen;
          authBase = structuredClone(
            authDrafts.get(chosen) || { type: chosen },
          );
          drawAuth();
        };
        drawAuth();
        parts.push(url.node, headers.node, tls.node, authType.node, authBox);
        specific = () => ({
          url: url.input.value,
          headers: headers.value(),
          verify_tls: tls.input.checked,
          auth: readAuth(),
        });
      }
      const timings = {};
      const timingGrid = el("div", { class: "form-grid" });
      for (const [k, l, v] of [
        ["startup_timeout", "Startup timeout (seconds)", 30],
        ["call_timeout", "Call timeout (seconds)", 60],
        ["stop_timeout", "Stop timeout (seconds)", 10],
        ["queue_timeout", "Queue timeout (seconds)", 30],
        ["concurrency", "Concurrent calls", 1],
        ["idle_seconds", "Idle reclaim (seconds)", 86400],
      ]) {
        const f = field(l, c[k] ?? v, "number");
        f.input.min = k === "idle_seconds" ? 0 : 1;
        timings[k] = f;
        timingGrid.append(f.node);
      }
      section.append(
        ...parts,
        el(
          "details",
          {},
          el("summary", {}, "Timeout, concurrency and reclaim settings"),
          timingGrid,
        ),
      );
      readConfig = () => ({
        ...c,
        ...specific(),
        ...Object.fromEntries(
          Object.entries(timings).map(([k, f]) => [k, Number(f.input.value)]),
        ),
      });
    }
    readForm = () => {
      const config = readConfig();
      return {
        ...model,
        name: name.input.value,
        slug: slug.input.value || undefined,
        description: description.input.value,
        tags: tags.input.value
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
        transport: transport.input.value,
        mode: policy.input.value,
        isolation: isolation.input.value,
        config_isolation:
          config.auth?.type === "oauth"
            ? config.auth.config_isolation || null
            : null,
        config,
      };
    };
    const redrawIsolation = (chosen, value) => {
      const normalized = normalizeIsolation(chosen, value);
      isolation.input.replaceChildren(
        ...isolationOptions(chosen).map(([v, l]) =>
          el("option", { value: v }, l),
        ),
      );
      isolation.input.value = normalized;
      return normalized;
    };
    isolation.input.onchange = () => {
      model = readForm();
      configForm();
    };
    let previousTransport = model.transport;
    transport.input.onchange = () => {
      const chosen = transport.input.value;
      try {
        transport.input.value = previousTransport;
        const saved = readForm(),
          before = saved.isolation;
        drafts.set(previousTransport, structuredClone(saved.config));
        model = {
          ...saved,
          transport: chosen,
          config: drafts.has(chosen)
            ? structuredClone(drafts.get(chosen))
            : { ...transportTemplate(chosen), ...saved.config },
        };
        transport.input.value = chosen;
        model.isolation = redrawIsolation(chosen, before);
        previousTransport = chosen;
        configForm();
        if (model.isolation !== before)
          toast(
            "Network transports do not support per-session isolation; switched to per-user isolation",
            "warning",
          );
        err.hidden = true;
      } catch (e) {
        transport.input.value = previousTransport;
        err.textContent = "Transport not switched: " + e.message;
        err.hidden = false;
      }
    };
    configForm();
  }
  build();
  const formBtn = button(
      "Form configuration",
      () => switchMode("form"),
      "active",
    ),
    jsonBtn = button("JSON configuration", () => switchMode("json"));
  function switchMode(next) {
    try {
      if (next === mode) return;
      if (mode === "form") {
        model = readForm();
        json.input.value = pretty(model);
      } else {
        model = json.value();
        if (
          !model ||
          !transportOptions.some((x) => x[0] === model.transport) ||
          !model.config
        )
          throw new Error(
            "Configuration needs a valid transport and config object",
          );
        build();
      }
      mode = next;
      formArea.hidden = mode !== "form";
      json.node.hidden = mode !== "json";
      formBtn.classList.toggle("active", mode === "form");
      jsonBtn.classList.toggle("active", mode === "json");
      err.hidden = true;
    } catch (e) {
      err.textContent = e.message;
      err.hidden = false;
    }
  }
  const current = () => (mode === "form" ? readForm() : json.value());
  const effective = (currentValue) =>
    secretDraft ? mergeEditorSecrets(currentValue, secretDraft) : currentValue;
  const templateButton = button("Fill in current transport template", () => {
    try {
      const c = current();
      model = {
        ...c,
        config: { ...transportTemplate(c.transport), ...c.config },
      };
      if (mode === "json") json.input.value = pretty(model);
      else build();
      err.hidden = true;
      toast(
        "Missing default fields filled in; existing configuration and extension fields preserved",
      );
    } catch (e) {
      err.textContent = e.message;
      err.hidden = false;
    }
  });
  const secretButton = button("Show sensitive fields", async () => {
    secretButton.disabled = true;
    err.hidden = true;
    try {
      const c = current();
      if (!secretsVisible) {
        const revealed = secretDraft || (await load(true));
        model = mergeEditorSecrets(c, revealed);
        secretsVisible = true;
        secretButton.textContent = "Hide sensitive fields";
      } else {
        secretDraft = structuredClone(c);
        model = maskEditorSecrets(c);
        secretsVisible = false;
        secretButton.textContent = "Show sensitive fields";
      }
      if (mode === "json") json.input.value = pretty(model);
      else build();
    } catch (e) {
      err.textContent = e.message;
      err.hidden = false;
    } finally {
      secretButton.disabled = !row;
    }
  });
  secretButton.disabled = !row;
  const proposalPayload = (c) => {
    const payload = Object.fromEntries(
      [
        "name",
        "slug",
        "description",
        "tags",
        "transport",
        "mode",
        "isolation",
        "config",
      ]
        .filter((k) => c[k] !== undefined)
        .map((k) => [k, c[k]]),
    );
    payload.config_isolation = Object.hasOwn(c, "config_isolation")
      ? c.config_isolation
      : (c.config?.auth?.config_isolation ?? null);
    return payload;
  };
  const persistProposal = (c) =>
    api(resource, { method: "PATCH", body: proposalPayload(effective(c)) });
  const testButton = button(
    proposal ? "Save and test" : "Diagnose connection",
    async () => {
      err.hidden = true;
      try {
        const c = effective(current());
        if (proposal) {
          await persistProposal(c);
          if (c.config?.auth?.type === "oauth") {
            toast(
              "OAuth types must be verified after approval and authorisation",
              "warning",
            );
            return;
          }
          detail(
            "Test result",
            await api(resource + "/test?summary=true", { method: "POST" }),
          );
          toast("Test succeeded", "success");
          refresh();
        } else
          detail(
            "Diagnostic result",
            await api("/mcps/diagnose", {
              method: "POST",
              body: {
                server_id: row?.id,
                revision: row?.revision,
                transport: c.transport,
                config: c.config,
                mode: c.mode,
                isolation: c.isolation,
                summary: true,
              },
            }),
          );
      } catch (e) {
        err.textContent = e.message;
        err.hidden = false;
      }
    },
  );
  const submit = el(
    "button",
    { type: "submit", class: "primary" },
    proposal
      ? "Save approval configuration"
      : row
        ? "Save changes"
        : "Create service",
  );
  const form = el(
    "form",
    { class: "stack" },
    el("div", { class: "tabs" }, formBtn, jsonBtn),
    formArea,
    json.node,
    el("div", { class: "actions" }, templateButton, secretButton),
    err,
    el("div", { class: "actions dialog-foot" }, testButton, submit),
  );
  form.noValidate = true;
  body.append(form);
  const d = dialog(
    proposal
      ? "Configure MCP proposal · " + row.name
      : row
        ? "Edit service · " + row.name
        : "Add MCP service",
    body,
  );
  form.onsubmit = async (e) => {
    e.preventDefault();
    submit.disabled = true;
    err.hidden = true;
    try {
      const c = effective(current());
      if (!c.name?.trim()) throw new Error("Please enter a service name");
      if (proposal) {
        await persistProposal(c);
        d.close();
        toast("Approval configuration saved", "success");
        refresh();
        return;
      }
      const payload = Object.fromEntries(
        [
          "name",
          "slug",
          "description",
          "tags",
          "transport",
          "mode",
          "isolation",
          "config",
          "revision",
        ]
          .filter((k) => c[k] !== undefined)
          .map((k) => [k, c[k]]),
      );
      const saved = await api(resource, {
        method: row ? "PATCH" : "POST",
        body: payload,
      });
      d.close();
      if (
        saved.cache_status === "error" ||
        saved.cache_status === "auth_required"
      )
        toast(
          "Configuration saved, but the tool catalogue is not ready yet. " +
            errorText({
              detail: saved.cache_error || saved.last_startup_error,
              code: saved.cache_error_code || saved.last_startup_error_code,
            }),
          "warning",
        );
      else toast("Service configuration saved", "success");
      refresh();
    } catch (x) {
      err.textContent = x.message;
      err.hidden = false;
    } finally {
      submit.disabled = false;
    }
  };
}
export const proposalEditor = (row, refresh) =>
  mcpEditor(row, refresh, { proposal: true });
function restTool(value, save) {
  let model = structuredClone(value);
  const name = field("Tool name", model.name),
    description = field("Tool description", model.description || ""),
    schema = jsonField(
      "Input JSON Schema",
      model.inputSchema || { type: "object", properties: {} },
    ),
    method = selectField("HTTP method", model.request?.method || "GET", [
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "HEAD",
      "OPTIONS",
    ]),
    url = field("Request URL", model.request?.url || ""),
    headers = jsonField("Request headers", model.request?.headers || {}),
    query = jsonField("Query parameters", model.request?.query || {}),
    request = jsonField(
      "Full request configuration",
      model.request || {},
      "Supports method, url, headers, query, json or body. Same-named fields above take precedence; other extension fields are preserved.",
    ),
    response = jsonField(
      "Response mapping",
      model.response || { type: "json", pointer: "", mapping: {} },
      'Example: {"type":"json","pointer":"/data","mapping":{"name":"/name"}}. Supported types: json, text, image, audio.',
    );
  name.input.required = true;
  url.input.required = true;
  formDialog(
    "REST tool and response mapping",
    [
      el(
        "div",
        { class: "form-grid" },
        name.node,
        description.node,
        method.node,
        url.node,
      ),
      schema.node,
      headers.node,
      query.node,
      request.node,
      response.node,
    ],
    async () => {
      const s = schema.value(),
        resp = response.value();
      if (!["json", "text", "image", "audio"].includes(resp.type))
        throw new Error("Response type must be json, text, image or audio");
      save({
        ...model,
        name: name.input.value,
        description: description.input.value,
        inputSchema: s,
        request: {
          ...request.value(),
          method: method.input.value,
          url: url.input.value,
          headers: headers.value(),
          query: query.value(),
        },
        response: resp,
      });
    },
  );
}
export function mcpTools(service, canManage) {
  return capabilityBrowser({
    resource: "/mcps/" + service.id + "/capabilities",
    title: service.name + " · Capability catalogue",
    onTool: canManage ? (tool) => testTool(service, tool) : null,
    refreshAction: canManage
      ? async () => {
          await api("/mcps/" + service.id + "/refresh", { method: "POST" });
          toast("Cache refreshed", "success");
        }
      : null,
    actions: canManage ? [button("Test cases", () => testCases(service))] : [],
  });
}
async function testCases(service) {
  const panel = el("div", { class: "stack" }, loading("Loading test cases…")),
    popup = dialog(service.name + " · Test cases", panel);
  try {
    const data = await api("/mcps/" + service.id + "/test-cases");
    if (!popup.isConnected) return;
    const fieldset = jsonField(
      "Explicit test cases",
      data.cases || [],
      'Only the cases you configure and enable are run. Format: [{"id":"case-1","name":"Query test","tool":"tool name","arguments":{},"enabled":true}]',
    );
    panel.replaceChildren(
      el(
        "p",
        { class: "notice" },
        "Batch testing only runs saved explicit cases and never calls unknown tools automatically.",
      ),
      fieldset.node,
      el(
        "div",
        { class: "actions" },
        button("Save cases", async () => {
          const cases = fieldset.value();
          if (!Array.isArray(cases))
            throw new Error("Test cases must be an array");
          await api("/mcps/" + service.id + "/test-cases", {
            method: "PUT",
            body: { cases },
          });
          toast("Test cases saved");
        }),
        button(
          "Run saved cases",
          async () =>
            jobDialog(
              await api("/mcps/" + service.id + "/test-all", {
                method: "POST",
              }),
            ),
          "primary",
        ),
      ),
    );
  } catch (error) {
    if (popup.isConnected)
      panel.replaceChildren(
        el("div", { class: "error", role: "alert" }, error.message),
      );
  }
}
function testTool(service, tool) {
  const abort = new AbortController();
  const schema = tool.inputSchema || {},
    props = schema.properties || {},
    fields = {},
    generated = el("div", { class: "form-grid" }),
    args = jsonField(
      "Tool arguments (JSON)",
      {},
      "Complex objects and arrays can be edited directly as JSON.",
    );
  let jsonMode = false;
  for (const [k, p] of Object.entries(props)) {
    let f;
    if (p.enum)
      f = selectField(
        k,
        p.default ?? p.enum[0],
        p.enum.map((x) => [String(x), String(x)]),
      );
    else if (p.type === "boolean") f = check(k, p.default ?? false);
    else if (["object", "array"].includes(p.type))
      f = jsonField(k, p.default ?? (p.type === "array" ? [] : {}));
    else
      f = field(
        k,
        p.default ?? "",
        p.type === "number" || p.type === "integer" ? "number" : "text",
        p.description || "",
      );
    if (schema.required?.includes(k) && p.type !== "boolean")
      f.input.required = true;
    fields[k] = [p, f];
    generated.append(f.node);
  }
  const read = () => {
    const out = {};
    for (const [k, [p, f]] of Object.entries(fields)) {
      if (p.type === "boolean") out[k] = f.input.checked;
      else if (f.input.value !== "" || schema.required?.includes(k)) {
        out[k] = p.enum
          ? p.enum.find((v) => String(v) === f.input.value)
          : ["object", "array"].includes(p.type)
            ? f.value()
            : ["number", "integer"].includes(p.type)
              ? Number(f.input.value)
              : f.input.value;
      }
    }
    return out;
  };
  args.node.hidden = true;
  const toggle = button("Switch to JSON arguments", () => {
    if (!jsonMode) {
      args.input.value = pretty(read());
      jsonMode = true;
      generated.hidden = true;
      args.node.hidden = false;
      toggle.textContent = "Use form arguments";
    } else {
      const parsed = args.value();
      for (const [k, [p, f]] of Object.entries(fields)) {
        if (p.type === "boolean") f.input.checked = !!parsed[k];
        else
          f.input.value = ["object", "array"].includes(p.type)
            ? pretty(parsed[k] ?? (p.type === "array" ? [] : {}))
            : (parsed[k] ?? "");
      }
      const extra = Object.keys(parsed).filter((k) => !fields[k]);
      if (extra.length)
        throw new Error(
          "JSON contains extension arguments " +
            extra.join(", ") +
            "; stay in JSON mode to keep them",
        );
      jsonMode = false;
      generated.hidden = false;
      args.node.hidden = true;
      toggle.textContent = "Switch to JSON arguments";
    }
  });
  if (!Object.keys(props).length) {
    jsonMode = true;
    generated.hidden = true;
    args.node.hidden = false;
  }
  const result = el("pre", {}, "Execution results will be shown here."),
    err = el("div", { class: "error", hidden: true }),
    submit = el("button", { type: "submit", class: "primary" }, "Run tool");
  const form = el(
    "form",
    { class: "stack" },
    el(
      "p",
      { class: "notice" },
      "This will actually call the downstream tool and may change data. Check the arguments before running.",
    ),
    toggle,
    generated,
    args.node,
    err,
    submit,
    result,
  );
  form.noValidate = true;
  form.onsubmit = async (e) => {
    e.preventDefault();
    submit.disabled = true;
    err.hidden = true;
    result.textContent = "Running…";
    try {
      const value = await api("/mcps/" + service.id + "/test", {
        method: "POST",
        body: { tool: tool.name, arguments: jsonMode ? args.value() : read() },
        signal: abort.signal,
      });
      await renderFullJson(result, value, { signal: abort.signal });
    } catch (x) {
      err.textContent = x.message;
      err.hidden = false;
      result.textContent = "Run failed";
    } finally {
      submit.disabled = false;
    }
  };
  const popup = dialog("Test · " + tool.name, form);
  popup.addEventListener("close", () => abort.abort(), { once: true });
}

export function transportTemplate(transport) {
  const common = {
    startup_timeout: 30,
    call_timeout: 60,
    stop_timeout: 10,
    queue_timeout: 30,
    concurrency: 1,
    idle_seconds: 86400,
  };
  if (transport === "stdio")
    return {
      ...common,
      command: "uv",
      args: [],
      env: {},
      cwd: null,
      encoding: "utf-8",
    };
  if (transport === "rest")
    return {
      ...common,
      tools: [],
      headers: {},
      verify_tls: true,
      auth: { type: "none" },
    };
  return {
    ...common,
    url: "",
    headers: {},
    verify_tls: true,
    auth: { type: "none" },
  };
}

export const credentialStateLabel = (state) =>
  ({
    not_required: "Not required",
    missing: "Not configured",
    pending_authorization: "Awaiting authorisation",
    expired: "Authorisation expired",
    needs_reauth: "Reauthorisation required",
    discovering: "Discovering",
    ready: "Ready",
    failed: "Discovery failed",
  })[state] || state;

function personalRefreshControls(service, initial, onChange) {
  if (!initial.refresh_supported) return null;
  const root = el("section", { class: "stack personal-capability-refresh" });
  const draw = (status, message = "", failed = false) => {
    const changed = status.revision !== service.revision,
      control = button("Refresh capability cache", async () => {
        let next = status,
          text = "",
          error = false;
        try {
          const value = await api(
            "/mcps/" + service.id + "/credentials/refresh",
            { method: "POST", body: { revision: service.revision } },
          );
          next = value;
          text =
            "Refreshed: " +
            value.tool_count +
            " tools · " +
            value.resource_count +
            " resources · " +
            value.prompt_count +
            " prompts · " +
            value.template_count +
            " resource templates";
        } catch (e) {
          text = e.message;
          error = true;
          try {
            next = await api("/mcps/" + service.id + "/credentials/status");
          } catch (failure) {
            next = {
              ...status,
              refresh_allowed: false,
              refresh_reason: failure.message,
            };
          }
        }
        if (root.isConnected) draw(next, text, error);
        await onChange();
      });
    control.disabled = changed || !status.refresh_allowed;
    root.replaceChildren(
      ...[
        el(
          "p",
          { class: "muted" },
          "Only refreshes your own capability cache; unsaved changes in the form are not saved.",
        ),
        control,
        changed
          ? el(
              "p",
              { class: "muted" },
              "The service configuration has changed; please close and reopen this dialog.",
            )
          : status.refresh_reason
            ? el("p", { class: "muted" }, status.refresh_reason)
            : null,
        message
          ? el(
              "div",
              {
                class: failed ? "error" : "notice",
                role: failed ? "alert" : "status",
              },
              message,
            )
          : null,
      ].filter(Boolean),
    );
  };
  draw(initial);
  return root;
}

function sharedOauthConfigSummary(status) {
  const summary = status.oauth_config_summary || {},
    labels = {
      auth_mode: "Client registration method",
      authorization_url: "Authorisation URL",
      token_url: "Token URL",
      client_id: "Client ID",
      scopes: "Scopes",
      client_name: "Client name",
      callback_path: "Callback path",
      cimd_metadata_source: "Metadata hosting method",
      cimd_external_url: "Metadata URL",
      token_endpoint_auth_method: "Token endpoint authentication method",
    };
  return el(
    "section",
    { class: "stack", style: "min-width:0;overflow-wrap:anywhere" },
    el(
      "p",
      { class: "notice" },
      "Shared configuration is maintained by administrators and the latest configuration is used for authorisation; there is no need to fill in a personal OAuth configuration.",
    ),
    ...Object.entries(labels)
      .filter(([key]) => summary[key] != null && summary[key] !== "")
      .map(([key, label]) =>
        el(
          "div",
          {},
          el("strong", {}, label + ": "),
          Array.isArray(summary[key])
            ? summary[key].join(" ")
            : String(summary[key]),
        ),
      ),
  );
}

export async function credentialDialog(service, onChange = () => {}) {
  const status = await api("/mcps/" + service.id + "/credentials/status"),
    authType = status.auth_type;
  service = { ...service, revision: status.revision ?? service.revision };
  const defs = {
    bearer: [["token", "Bearer Token", "password"]],
    basic: [
      ["username", "Username", "text"],
      ["password", "Password", "password"],
    ],
    api_key: [
      ["header", "Header name (e.g. X-API-Key)", "text"],
      ["value", "API Key", "password"],
    ],
    oauth: [
      ["authorization_url", "Authorisation URL", "url"],
      ["token_url", "Token URL", "url"],
      ["client_id", "Client ID", "text"],
      ["client_secret", "Client Secret", "password"],
      ["scopes", "Scopes (space-separated)", "text"],
    ],
  }[authType];
  if (!defs)
    throw new Error("This service does not require personal credentials");
  if (authType === "oauth") {
    if (status.config_isolation === "shared") {
      dialog("OAuth configuration", sharedOauthConfigSummary(status));
      return;
    }
    const oauth = oauthFields(status.oauth_config || {}, {
      allowAutomatic: ["streamable-http", "sse"].includes(service.transport),
    });
    formDialog(
      "OAuth configuration",
      [oauth.node, personalRefreshControls(service, status, onChange)],
      async () => {
        const auth = { ...oauth.value(), config_isolation: "user" };
        const next = await api("/mcps/" + service.id + "/credentials", {
          method: "PUT",
          body: { revision: service.revision, auth },
        });
        toast(
          "Personal credentials saved, status: " +
            credentialStateLabel(next.state),
          "success",
        );
        onChange();
      },
    );
    return;
  }
  const fields = Object.fromEntries(
    defs.map(([key, label, type]) => [
      key,
      field(label, key === "header" ? "X-API-Key" : "", type),
    ]),
  );
  for (const [key] of defs) fields[key].input.required = true;
  formDialog(
    "Configure credentials",
    [
      ...defs.map(([key]) => fields[key].node),
      personalRefreshControls(service, status, onChange),
    ],
    async () => {
      const auth = { type: authType };
      for (const [key] of defs) auth[key] = fields[key].input.value;
      const next = await api("/mcps/" + service.id + "/credentials", {
        method: "PUT",
        body: { revision: service.revision, auth },
      });
      toast(
        "Personal credentials saved, status: " +
          credentialStateLabel(next.state),
        "success",
      );
      onChange();
    },
  );
}

export async function oauthDialog(
  service,
  canManage,
  onChange = () => {},
  returnTo = "mcps",
) {
  const state = await api("/mcps/" + service.id + "/oauth/status"),
    content = el("div", { class: "stack" });
  const stateText = (value) =>
    value.authorized
      ? "The current user has completed OAuth authorisation."
      : value.state === "needs_reauth"
        ? "Authorisation is no longer valid; click Reauthorise to continue using it."
        : "The current user has not completed OAuth authorisation, or it has expired. Other users' personal authorisations cannot be reused.";
  const authorizationStatus = el("p", { class: "notice" }, stateText(state));
  content.append(authorizationStatus);
  content.append(
    el(
      "p",
      { class: "muted" },
      'Authorisation does not automatically enable a disabled service. After returning from authorisation, click "Recheck authorisation status"; you can refresh your own capability cache in your profile, and administrators can also verify and start the service. The available catalogue is only restored once tools are read successfully. The failure time in the list is the time of the previous attempt.',
    ),
  );
  let authorizationEpoch = 0;
  const clearAuthorizationLinks = () =>
    content
      .querySelectorAll('a[target="_blank"]')
      .forEach((link) => link.remove());
  const d = dialog("Authorise service", content);
  if (returnTo === "profile") {
    try {
      const personal = await api("/mcps/" + service.id + "/credentials/status");
      if (d.isConnected)
        content.append(
          ...[
            personal.config_isolation === "shared"
              ? sharedOauthConfigSummary(personal)
              : null,
            personalRefreshControls(
              { ...service, revision: personal.revision ?? service.revision },
              personal,
              onChange,
            ),
          ].filter(Boolean),
        );
    } catch (error) {
      if (d.isConnected)
        content.append(
          el("p", { class: "error", role: "alert" }, error.message),
        );
    }
  }
  if (state.refresh_available)
    content.append(
      button("Refresh authorisation", async () => {
        try {
          await api("/mcps/" + service.id + "/oauth/refresh", {
            method: "POST",
          });
          toast("OAuth authorisation refreshed", "success");
        } finally {
          d.close();
          await oauthDialog(service, canManage, onChange, returnTo);
          onChange();
        }
      }),
    );
  content.append(
    button("Recheck authorisation status", async () => {
      d.close();
      await oauthDialog(service, canManage, onChange, returnTo);
    }),
  );
  if (state.isolation === "user" || canManage) {
    const recovery = el("p", { class: "notice", role: "status", hidden: true });
    content.append(
      button("Reset authorisation", () =>
        formDialog(
          "Reset authorisation",
          [
            el(
              "p",
              {},
              "This clears incomplete authorisation flows and the dynamic client registration cache within this authorisation scope. It does not revoke tokens already issued. After resetting, close all old authorisation tabs and start authorisation again.",
            ),
          ],
          async () => {
            const result = await api("/mcps/" + service.id + "/oauth/reset", {
              method: "POST",
            });
            authorizationEpoch++;
            clearAuthorizationLinks();
            if (d.isConnected) {
              recovery.textContent =
                result.message ||
                "Incomplete authorisation flows cleared; close all old authorisation tabs and start authorisation again.";
              recovery.hidden = false;
              try {
                authorizationStatus.textContent = stateText(
                  await api("/mcps/" + service.id + "/oauth/status"),
                );
              } catch (error) {
                content.append(
                  el(
                    "p",
                    { class: "error", role: "alert" },
                    "Reset completed, but the authorisation status has not been updated yet: " +
                      error.message,
                  ),
                );
              }
            }
            onChange();
          },
          { saveLabel: "Confirm reset" },
        ),
      ),
      recovery,
    );
  }
  if (state.authorized && canManage)
    content.append(
      button(
        "Verify and start",
        async () => {
          try {
            await api("/mcps/" + service.id + "/start", { method: "POST" });
            toast("Verification succeeded; service started", "success");
            d.close();
          } finally {
            onChange();
          }
        },
        "primary",
      ),
    );
  if (state.authorized)
    content.append(
      button(
        "Disconnect OAuth authorisation",
        () =>
          formDialog(
            "Confirm action",
            [
              el(
                "p",
                {},
                "After disconnecting, you will need to reauthorise to call this service. Other users' authorisations are not affected.",
              ),
            ],
            async () => {
              await api("/mcps/" + service.id + "/oauth/disconnect", {
                method: "POST",
              });
              d.close();
              toast("OAuth authorisation disconnected");
              onChange();
            },
            { saveLabel: "Confirm" },
          ),
        "danger",
      ),
    );
  const authorize = async () => {
    const request = ++authorizationEpoch;
    clearAuthorizationLinks();
    try {
      const result = await api("/mcps/" + service.id + "/oauth/start", {
        method: "POST",
        body: { return_to: returnTo },
      });
      if (!d.isConnected || request !== authorizationEpoch) return;
      const url = new URL(result.authorization_url);
      if (!["http:", "https:"].includes(url.protocol))
        throw new Error("Authorisation URL is not supported");
      content.append(
        el(
          "a",
          { href: url.href, target: "_blank", rel: "noopener noreferrer" },
          "Open authorisation page",
        ),
      );
    } catch (e) {
      if (d.isConnected && request === authorizationEpoch)
        content.append(el("p", { class: "error", role: "alert" }, e.message));
    }
  };
  content.append(
    button(
      state.authorized || state.state === "needs_reauth"
        ? "Reauthorise"
        : "Start authorisation",
      authorize,
      "primary",
    ),
  );
}
