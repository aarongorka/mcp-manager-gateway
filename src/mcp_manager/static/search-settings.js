import { el, api, button, field, check, toast } from "./core.js";

export async function embeddingSettings(signal) {
  const [saved, system] = await Promise.all([
    api("/settings/embedding", { signal }),
    api("/settings", { signal }),
  ]);
  const card = el(
    "section",
    { class: "card stack" },
    el("h2", {}, "Tool search"),
    el(
      "p",
      { class: "notice" },
      "On-demand discovery prioritises exact name matches, combined with field keywords, fuzzy matching and vector semantic search. If the vector endpoint is unavailable, it falls back to keyword search automatically.",
    ),
  );
  const enabled = check("Enable vector semantic search", saved.enabled),
    grid = el("div", { class: "form-grid settings-grid" });
  const definitions = [
    [
      "base_url",
      "Embedding endpoint URL",
      "url",
      "For example http://localhost:8098 or http://localhost:8098/v1. A full /embeddings URL is also supported.",
    ],
    [
      "model",
      "Embedding model",
      "text",
      "Enter the embedding model name the endpoint actually provides, for example BAAI/bge-m3. Reranker models cannot be used with this endpoint.",
    ],
    [
      "api_key",
      "Embedding API Key",
      "password",
      "The key is stored encrypted. [REDACTED] keeps the existing key; clearing it and saving deletes the key.",
    ],
    [
      "timeout_seconds",
      "Interactive search timeout (seconds)",
      "number",
      "Defaults to 2 seconds. If the endpoint is unavailable or times out, it falls back to keyword search immediately.",
    ],
    [
      "build_timeout_seconds",
      "Background vector build timeout (seconds)",
      "number",
      "Defaults to 30 seconds. Only affects the background incremental build after catalogue publication and does not block interactive search.",
    ],
    [
      "min_similarity",
      "Minimum semantic similarity",
      "number",
      "Range -1 to 1, default 0.5. A higher threshold yields fewer semantic candidates. Saved custom values are not changed automatically.",
    ],
  ];
  const fields = {};
  for (const [key, label, type, hint] of definitions) {
    const f = field(label, saved[key], type, hint);
    f.input.setAttribute("aria-label", label);
    fields[key] = f.input;
    if (["timeout_seconds", "build_timeout_seconds"].includes(key)) {
      f.input.min = 0.1;
      f.input.max = 60;
      f.input.step = 0.1;
    }
    if (key === "min_similarity") {
      f.input.min = -1;
      f.input.max = 1;
      f.input.step = 0.01;
    }
    grid.append(f.node);
  }
  const status = el("p", { role: "status", "aria-live": "polite" }),
    errors = el("p", { class: "error", role: "alert", hidden: true });
  const payload = () => ({
    enabled: enabled.input.checked,
    ...Object.fromEntries(
      definitions.map(([key, , type]) => [
        key,
        type === "number" ? Number(fields[key].value) : fields[key].value,
      ]),
    ),
  });
  const busy = (value) => {
    save.disabled = value;
    probe.disabled = value;
  };
  const save = button(
    "Save search settings",
    async () => {
      busy(true);
      errors.hidden = true;
      status.textContent = "Saving…";
      try {
        const result = await api("/settings/embedding", {
          method: "PATCH",
          body: payload(),
        });
        for (const [key] of definitions) fields[key].value = result[key];
        status.textContent = "Search settings saved.";
      } catch (e) {
        status.textContent = "";
        errors.textContent = e.message;
        errors.hidden = false;
      } finally {
        busy(false);
      }
    },
    "primary",
  );
  const probe = button("Test saved connection", async () => {
    busy(true);
    errors.hidden = true;
    status.textContent = "Testing saved model configuration…";
    try {
      const result = await api("/settings/embedding/test", { method: "POST" });
      status.textContent =
        result.status === "ready"
          ? "Connection OK: " +
            result.model +
            ", vector dimension " +
            result.dimension +
            "."
          : result.status === "disabled"
            ? "Vector search is not enabled. Enable it and save before testing."
            : "Connection unavailable; search will fall back to keyword mode. Reason: " +
              (result.reason || "unknown");
    } catch (e) {
      status.textContent = "";
      errors.textContent = e.message;
      errors.hidden = false;
    } finally {
      busy(false);
    }
  });
  card.append(
    enabled.node,
    grid,
    el(
      "p",
      { class: "notice" },
      "Only descriptive metadata for services and tools, plus search queries, are sent to this endpoint. MCP connection credentials and actual tool call arguments are never sent.",
    ),
    el("div", { class: "actions" }, save, probe),
    status,
    errors,
  );
  const inject = check(
    "Enable embedded resource injection",
    system["embedded_resource.inject"] === true,
  );
  const native = check(
    "Expose native resources",
    system.exposeNativeResources !== false,
  );
  const nativeHint = el(
    "p",
    { class: "notice", hidden: native.input.checked },
    'To discover resources on demand, enable "Enable resource tools" in the access token. That option independently controls MMG\'s resource search and read tools.',
  );
  native.input.onchange = () => (nativeHint.hidden = native.input.checked);
  const compatibilityStatus = el("p", {
      role: "status",
      "aria-live": "polite",
    }),
    compatibilityError = el("p", {
      class: "error",
      role: "alert",
      hidden: true,
    });
  const compatibilitySave = button(
    "Save resource compatibility settings",
    async () => {
      compatibilitySave.disabled = true;
      inject.input.disabled = true;
      native.input.disabled = true;
      compatibilityError.hidden = true;
      compatibilityStatus.textContent = "Saving…";
      try {
        const result = await api("/settings", {
          method: "PATCH",
          body: {
            "embedded_resource.inject": inject.input.checked,
            exposeNativeResources: native.input.checked,
          },
        });
        inject.input.checked = result["embedded_resource.inject"];
        native.input.checked = result.exposeNativeResources;
        nativeHint.hidden = native.input.checked;
        compatibilityStatus.textContent =
          "Resource compatibility settings saved.";
        if (!native.input.checked)
          toast(
            'Native resource lists are now hidden. Tokens that need on-demand resource discovery can enable "Enable resource tools"; known URIs can still be read.',
            "warning",
          );
      } catch (e) {
        compatibilityStatus.textContent = "";
        compatibilityError.textContent = e.message;
        compatibilityError.hidden = false;
      } finally {
        compatibilitySave.disabled = false;
        inject.input.disabled = false;
        native.input.disabled = false;
      }
    },
    "primary",
  );
  inject.input.setAttribute("aria-describedby", "embedded-resource-hint");
  native.input.setAttribute("aria-describedby", "native-resource-hint");
  const compatibility = el(
    "section",
    { class: "card resource-compatibility" },
    el("h2", {}, "Resource compatibility"),
    el(
      "div",
      { class: "resource-compat-option" },
      inject.node,
      el(
        "p",
        { id: "embedded-resource-hint", class: "muted" },
        "Off by default. Enable when the client does not support embedded resources; this generates temporary session snapshots. Disabling injection clears the snapshots.",
      ),
    ),
    el(
      "div",
      { class: "resource-compat-option" },
      native.node,
      el(
        "p",
        { id: "native-resource-hint", class: "muted" },
        "On by default. When off, only the native resource, prompt and template lists (including temporary resources) are hidden; known URIs can still be read.",
      ),
    ),
    nativeHint,
    el("div", { class: "actions" }, compatibilitySave),
    compatibilityStatus,
    compatibilityError,
  );
  return el("div", { class: "stack" }, card, compatibility);
}
