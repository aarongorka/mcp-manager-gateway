import {
  el,
  field,
  selectField,
  button,
  api,
  download,
  pretty,
} from "./core.js";

export function cimdFields(initial, { callback, mode, clientName }) {
  const source = selectField(
    "CIMD metadata hosting method",
    initial.cimd_metadata_source || "mmg",
    [
      ["mmg", "Hosted by MMG"],
      ["external", "External static hosting (works on internal networks)"],
    ],
  );
  const address = field(
    "Client metadata hosting URL",
    initial.cimd_external_url || "",
    "url",
    "A public HTTPS address that directly returns the JSON, e.g. https://username.github.io/client-metadata.json; any file name is allowed, but HTTP redirects are not supported.",
  );
  address.input.setAttribute("aria-label", "Client metadata hosting URL");
  address.input.spellcheck = false;
  const editor = field(
    "Metadata JSON",
    initial.cimd_metadata ? pretty(initial.cimd_metadata) : "",
    "textarea",
    'client_id must match the hosting URL above character for character; redirect_uris must include the full callback address shown under "MMG actual callback address" above. Editing the JSON does not change the callback address MMG actually uses.',
  );
  editor.input.setAttribute("aria-label", "Metadata JSON");
  editor.input.className = "json";
  editor.input.spellcheck = false;
  const preview = el(
    "details",
    { class: "cimd-preview" },
    el("summary", {}, "Preview / edit metadata JSON"),
    editor.node,
  );
  const status = el(
    "div",
    { class: "cimd-status muted", role: "status", "aria-live": "polite" },
    "Online file not verified",
  );
  const callbackValue = el(
    "code",
    { class: "cimd-callback" },
    "Reading callback configuration…",
  );
  const callbackInfo = el(
    "div",
    { class: "cimd-callback-info" },
    el("strong", {}, "MMG actual callback address"),
    callbackValue,
  );
  const warning = el("p", { class: "notice cimd-warning", hidden: true });
  const hostingHelp = el("p", { class: "notice" });
  const currentName = () => clientName.value.trim() || "Codex";
  let epoch = 0,
    contextEpoch = 0,
    loaded = false,
    active = false,
    context = null,
    generatedKey = null;
  const key = () =>
    JSON.stringify([
      source.input.value,
      address.input.value,
      callback.value,
      editor.input.value,
    ]);
  const activeCimd = () =>
    ["prefer_cimd_fallback_dcr", "cimd_only"].includes(mode.value);
  const external = () => activeCimd() && source.input.value === "external";
  function mark(text, failed = false) {
    status.textContent = text;
    status.className = "cimd-status " + (failed ? "error" : "muted");
    status.setAttribute("role", failed ? "alert" : "status");
  }
  function stale() {
    epoch++;
    mark(
      editor.input.value
        ? "Stale: configuration or edited content has changed; publish the current JSON and verify again."
        : "Online file not verified",
    );
  }
  function data() {
    let metadata;
    if (editor.input.value.trim()) {
      try {
        metadata = JSON.parse(editor.input.value);
      } catch {
        throw new Error("Metadata JSON is malformed; fix it and try again");
      }
      if (!metadata || Array.isArray(metadata) || typeof metadata !== "object")
        throw new Error("Metadata JSON must be an object");
      const forbidden = new Set([
        "client_secret",
        "client_secret_expires_at",
        "access_token",
        "refresh_token",
        "id_token",
        "registration_access_token",
        "private_key",
        "d",
        "p",
        "q",
        "dp",
        "dq",
        "qi",
        "oth",
        "k",
      ]);
      const inspect = (value) => {
        if (Array.isArray(value)) {
          for (const item of value) inspect(item);
        } else if (value && typeof value === "object") {
          for (const [name, item] of Object.entries(value)) {
            if (forbidden.has(name.toLowerCase()))
              throw new Error(
                "Public metadata must not contain secrets, tokens or private keys; remove the sensitive fields first",
              );
            inspect(item);
          }
        } else if (typeof value === "number" && !Number.isFinite(value))
          throw new Error("Metadata numbers must be finite JSON numbers");
      };
      inspect(metadata);
    }
    return {
      source: "external",
      url: address.input.value,
      callback_path: callback.value,
      ...(metadata ? { metadata } : {}),
    };
  }
  function showResult(result) {
    if (result.ok)
      mark(
        "Online file verified · " +
          new Date(result.verified_at * 1000).toLocaleString() +
          "; this does not mean the target service has accepted it or completed authorisation.",
      );
    else if (result.status === "stale")
      mark(
        "Verification expired; it will be re-verified when authorisation starts.",
      );
    else if (result.status === "failed")
      mark("[" + result.code + "] " + result.message, true);
    else
      mark(
        "Online file not verified; MMG will verify it automatically when authorisation starts.",
      );
  }
  async function refreshStatus() {
    if (!external() || !address.input.value) return;
    const version = ++epoch,
      snapshot = key();
    try {
      const result = await api("/oauth/client-metadata/status", {
        method: "POST",
        body: data(),
      });
      if (version === epoch && snapshot === key() && external())
        showResult(result);
    } catch (error) {
      if (version === epoch) mark(error.message, true);
    }
  }
  async function loadContext() {
    const version = ++contextEpoch,
      path = callback.value;
    try {
      const result = await api(
        "/oauth/client-metadata/context?" +
          new URLSearchParams({ callback_path: path }),
      );
      if (version !== contextEpoch) return;
      context = result;
      callbackValue.textContent =
        result.redirect_uri || result.public_url || "PUBLIC_URL not configured";
      const hints = [];
      if (result.message) hints.push(result.message);
      if (result.redirect_uri) {
        const expected = new URL(result.redirect_uri);
        if (expected.hostname !== location.hostname)
          hints.push(
            "The current console host differs from the callback host; sign in via the MMG host matching the callback address first, then complete authorisation in the same browser.",
          );
        hints.push(
          "The callback address must be reachable by the browser that starts authorisation; 127.0.0.1 only works when the browser and MMG are on the same machine. For cross-device access, use an address the browser can reach (such as an internal HTTPS address or a public domain).",
        );
      }
      warning.textContent = hints.join(" ");
      warning.hidden = !hints.length;
    } catch (error) {
      if (version === contextEpoch) {
        callbackValue.textContent = "Unable to read callback configuration";
        warning.textContent = error.message;
        warning.hidden = false;
      }
    }
  }
  const generate = button("Generate JSON", async () => {
    const version = ++epoch,
      snapshot = key(),
      path = callback.value,
      name = currentName();
    try {
      const value = await api(
        "/oauth/client-metadata/template?" +
          new URLSearchParams({
            source: "external",
            hosting_url: address.input.value,
            callback_path: path,
            client_name: name,
          }),
      );
      if (
        version !== epoch ||
        snapshot !== key() ||
        name !== currentName() ||
        !external()
      )
        return;
      editor.input.value = pretty(value);
      generatedKey = JSON.stringify([address.input.value, path]);
      preview.open = true;
      mark(
        "JSON generated; copy or download it, publish it to the URL above, then verify the online file.",
      );
    } catch (error) {
      if (version === epoch) mark(error.message, true);
    }
  });
  function exportText() {
    const payload = data();
    if (!payload.metadata)
      throw new Error("Generate or enter the metadata JSON first");
    if (
      generatedKey &&
      generatedKey !== JSON.stringify([address.input.value, callback.value])
    )
      throw new Error(
        "The hosting URL or callback has changed; regenerate or correct the JSON",
      );
    if (payload.metadata.client_id !== address.input.value)
      throw new Error("client_id in the JSON must match the hosting URL");
    return pretty(payload.metadata);
  }
  const copy = button("Copy JSON", async () => {
    try {
      const value = exportText();
      if (!navigator.clipboard?.writeText) {
        preview.open = true;
        editor.input.focus();
        editor.input.select();
        mark(
          "This browser does not support direct copying; the JSON is selected, so use your system copy action.",
        );
        return;
      }
      await navigator.clipboard.writeText(value);
      mark("JSON copied; verify the online file after publishing.");
    } catch (error) {
      mark(error.message, true);
    }
  });
  const save = button("Download JSON", () => {
    try {
      download("client-metadata.json", exportText());
    } catch (error) {
      mark(error.message, true);
    }
  });
  const verify = button(
    "Verify online file",
    async () => {
      const version = ++epoch,
        snapshot = key();
      mark("Verifying online file…");
      try {
        const result = await api("/oauth/client-metadata/verify", {
          method: "POST",
          body: data(),
        });
        if (version === epoch && snapshot === key() && external())
          showResult(result);
      } catch (error) {
        if (version === epoch) mark(error.message, true);
      }
    },
    "primary",
  );
  const externalBox = el(
    "div",
    { class: "stack cimd-external" },
    el(
      "p",
      { class: "muted" },
      "Enter the URL → generate and publish the JSON → verify the online file",
    ),
    address.node,
    el("div", { class: "cimd-actions" }, generate, copy, save, verify),
    status,
    preview,
    el(
      "small",
      { class: "muted" },
      "The file should allow anonymous reads and return application/json; do not publish tokens, secrets or private keys. Verification only confirms that MMG can read the file and the content matches; the target authorisation server may still impose additional restrictions.",
    ),
  );
  const node = el(
    "section",
    { class: "stack span2 cimd-fields" },
    source.node,
    hostingHelp,
    callbackInfo,
    warning,
    externalBox,
  );
  source.input.addEventListener("change", () => {
    stale();
    sync();
    refreshStatus();
  });
  address.input.addEventListener("input", stale);
  address.input.addEventListener("blur", refreshStatus);
  editor.input.addEventListener("input", () => {
    generatedKey = null;
    stale();
  });
  callback.addEventListener("change", () => {
    stale();
    loadContext();
    refreshStatus();
  });
  function sync() {
    hostingHelp.textContent =
      source.input.value === "external"
        ? "Generate a static client-metadata.json and deploy it to a platform such as GitHub Pages or Vercel; MMG can stay on this machine or your internal network. Enter the deployed HTTPS address (the client_id), generate and deploy the file, then click Verify. The callback must still be reached by the same signed-in browser."
        : 'MMG serves the metadata at {PUBLIC_URL}/oauth/client-metadata.json. PUBLIC_URL must be a stable, publicly reachable HTTPS address set through an environment variable before startup. If PUBLIC_URL is http://127.0.0.1:8765 or an internal address, CIMD will be unavailable; use "External static hosting" or fall back to DCR.';
    active = activeCimd();
    node.hidden = !active;
    externalBox.hidden = !external();
    address.input.disabled = !external();
    address.input.required = external();
    editor.input.disabled = !external();
    if (active && !loaded) {
      loaded = true;
      loadContext();
      refreshStatus();
    }
  }
  sync();
  return {
    node,
    sync,
    value(validate = true) {
      const result = {};
      if (source.input.value === "external" || initial.cimd_metadata_source) {
        result.cimd_metadata_source = source.input.value;
      }
      if (address.input.value) result.cimd_external_url = address.input.value;
      if (external() && validate) {
        if (!address.input.value)
          throw new Error("Enter the client metadata hosting URL");
        const u = new URL(address.input.value);
        if (
          u.protocol !== "https:" ||
          !u.pathname ||
          u.username ||
          u.password ||
          u.hash
        )
          throw new Error(
            "The metadata hosting URL must be an HTTPS address with a path and no credentials or fragment",
          );
      }
      try {
        if (editor.input.value.trim()) result.cimd_metadata = data().metadata;
      } catch (error) {
        if (external() && validate) throw error;
        else if (initial.cimd_metadata)
          result.cimd_metadata = initial.cimd_metadata;
      }
      return result;
    },
  };
}
