import { api, el, field, selectField, check, date } from "./core.js";

export async function outboundSettings(signal) {
  let current = await api("/settings/outbound-proxy", { signal });
  const enabled = check("Enable outbound proxy", current.enabled);
  const mode = selectField(
    "Proxy mode",
    current.mode === "env" ? "env" : "manual",
    [
      ["manual", "Manual configuration"],
      ["env", "Follow environment variables (advanced)"],
    ],
  );
  const scheme = selectField("Proxy protocol", current.scheme, [
    "http",
    "https",
    "socks5",
    "socks5h",
  ]);
  const host = field("Proxy host", current.host),
    port = field("Proxy port", current.port, "number");
  port.input.min = 1;
  port.input.max = 65535;
  const auth = selectField("Proxy authentication", current.auth_type, [
    ["none", "No authentication"],
    ["basic", "Username / password"],
  ]);
  const username = field("Proxy username", current.username);
  const password = field(
    "Proxy password",
    current.password,
    "password",
    "Leave blank for proxies without a password. [REDACTED] keeps the saved password; clear it to delete the password.",
  );
  password.input.autocomplete = "new-password";
  password.input.setAttribute("aria-label", "Proxy password");
  const listMode = selectField("List mode", current.list_mode, [
    [
      "blacklist",
      "Blacklist: listed targets connect directly, others use the proxy",
    ],
    [
      "whitelist",
      "Whitelist: listed targets use the proxy, others connect directly",
    ],
  ]);
  const entries = field(
    "Target list",
    current.list_entries.join("\n"),
    "textarea",
    "One target per line: exact hostname / IP matches take priority, then CIDR (matches IP literals only), then *. wildcards. For example api.example.com, 192.0.2.0/24, *.example.com (excludes the apex domain). If the blacklist is empty, everything uses the proxy.",
  );
  entries.input.setAttribute("aria-label", "Target list");
  const ssl = selectField("SSL verification", current.ssl_verify, [
    ["default", "Default verification"],
    ["custom_ca", "Custom CA"],
    ["insecure", "Disable verification (temporary debugging)"],
  ]);
  const target = field(
    "Proxy validation URL",
    current.validation_url,
    "url",
    "The connection test requests this address through the proxy. Results are advisory and do not affect saving. Change it to a lightweight endpoint reachable from your deployment.",
  );
  const warning = el(
    "p",
    { class: "error", hidden: true },
    "Disabling SSL verification risks certificate impersonation. Use only for temporary debugging.",
  );
  const socks = el(
    "p",
    { class: "notice", hidden: true },
    "SOCKS requires httpx[socks] (included in the standard install). Currently both socks5 and socks5h resolve DNS at the proxy.",
  );
  const controls = [
    mode,
    scheme,
    host,
    port,
    auth,
    username,
    password,
    listMode,
    entries,
    ssl,
    target,
  ];
  const status = el("div", {
    role: "status",
    "aria-live": "polite",
    hidden: true,
  });
  const save = el(
    "button",
    { type: "button", class: "primary" },
    "Save proxy settings",
  );
  const test = el("button", { type: "button" }, "Test proxy connection");
  const upload = el("input", {
    type: "file",
    accept: ".pem,.crt,.cer,application/x-pem-file",
    hidden: true,
    "aria-label": "Upload CA file",
  });
  const uploadButton = el("button", { type: "button" }, "Upload CA file"),
    remove = el(
      "button",
      { type: "button", class: "danger" },
      "Remove CA file",
    );
  const caInfo = el("p", { "aria-live": "polite" });
  const ca = el(
    "section",
    { class: "stack span2", role: "group", "aria-label": "Custom CA file" },
    el("h3", {}, "Custom CA file"),
    caInfo,
    el(
      "p",
      { class: "muted" },
      "Only one PEM CA bundle is supported (maximum 1 MiB). Merge multiple CAs into one PEM yourself. Uploading again overwrites the current CA.",
    ),
    el("div", { class: "actions" }, uploadButton, remove),
    upload,
    el(
      "small",
      {},
      "Switching the verification mode keeps the file. Removing a CA that is in use restores default verification.",
    ),
  );
  let busy = false;
  const sync = () => {
    const on = enabled.input.checked,
      manual = mode.input.value === "manual",
      basic = manual && auth.input.value === "basic";
    for (const control of controls) control.input.disabled = busy || !on;
    for (const control of [
      scheme,
      host,
      port,
      auth,
      username,
      password,
      listMode,
      entries,
    ])
      control.input.disabled = busy || !on || !manual;
    for (const control of [username, password]) {
      control.node.hidden = !basic;
      control.input.disabled = busy || !on || !basic;
    }
    ca.hidden = ssl.input.value !== "custom_ca";
    upload.disabled = uploadButton.disabled = busy || !on;
    remove.hidden = !current.custom_ca;
    remove.disabled = busy || !on;
    uploadButton.textContent = current.custom_ca
      ? "Upload again"
      : "Upload CA file";
    const metadata = current.custom_ca;
    caInfo.textContent = metadata
      ? metadata.available
        ? metadata.filename + " · uploaded " + date(metadata.uploaded_at)
        : metadata.filename + " · file unavailable, please upload again"
      : "No CA file uploaded yet";
    caInfo.className = metadata?.available ? "success" : "muted";
    warning.hidden = !on || ssl.input.value !== "insecure";
    socks.hidden = !on || !manual || !scheme.input.value.startsWith("socks");
    enabled.input.disabled = busy;
    save.disabled = busy;
    test.disabled = busy || !on;
  };
  const value = () => ({
    ...current,
    enabled: enabled.input.checked,
    mode: enabled.input.checked ? mode.input.value : "disabled",
    scheme: scheme.input.value,
    host: host.input.value,
    port: Number(port.input.value),
    auth_type: auth.input.value,
    username: username.input.value,
    password: password.input.value,
    list_mode: listMode.input.value,
    list_entries: entries.input.value
      .split(/[\n,]/)
      .map((x) => x.trim())
      .filter(Boolean),
    ssl_verify: ssl.input.value,
    validation_url: target.input.value,
  });
  const node = el(
    "section",
    { class: "card stack outbound-settings" },
    el("h2", {}, "Network and proxy"),
    el(
      "p",
      { class: "notice" },
      "Connects directly by default and ignores environment variable proxies. Configuration applies consistently across Windows, Linux and macOS. After a successful save, the next outbound request uses the new configuration; in-flight requests complete as before.",
    ),
    enabled.node,
    el(
      "div",
      { class: "form-grid settings-grid" },
      mode.node,
      scheme.node,
      host.node,
      port.node,
      auth.node,
      username.node,
      password.node,
      listMode.node,
      entries.node,
      ssl.node,
      ca,
      target.node,
    ),
    socks,
    warning,
    status,
    el("div", { class: "actions" }, save, test),
  );
  for (const control of [enabled, mode, auth, scheme, ssl])
    control.input.addEventListener("change", sync);
  node.addEventListener("keydown", (event) => {
    if (
      event.key === "Enter" &&
      ["INPUT", "SELECT"].includes(event.target.tagName) &&
      event.target.type !== "file"
    ) {
      event.preventDefault();
      save.click();
    }
  });
  const action = async (kind, file) => {
    if (busy) return;
    busy = true;
    sync();
    status.hidden = false;
    status.className = "muted";
    status.setAttribute("role", "status");
    status.textContent =
      kind === "test"
        ? "Testing…"
        : kind === "upload"
          ? "Validating and uploading…"
          : kind === "remove"
            ? "Removing…"
            : "Saving…";
    try {
      if (kind === "test") {
        const result = await api("/settings/outbound-proxy/test", {
          method: "POST",
          body: value(),
          signal,
        });
        status.textContent = result.detail;
        status.className = result.ok ? "success" : "notice";
      } else if (kind === "upload") {
        if (file.size > 1024 * 1024)
          throw new Error("CA file must not exceed 1 MiB");
        current = await api("/settings/outbound-proxy/ca", {
          method: "POST",
          body: { pem: await file.text() },
          signal,
        });
        status.textContent = "CA file uploaded successfully";
        status.className = "success";
      } else if (kind === "remove") {
        current = await api("/settings/outbound-proxy/ca", {
          method: "DELETE",
          signal,
        });
        ssl.input.value = current.ssl_verify;
        status.textContent = "CA file removed; default verification restored";
        status.className = "success";
      } else {
        const draft = value();
        current = await api("/settings/outbound-proxy", {
          method: "PATCH",
          body: draft,
          signal,
        });
        password.input.value = current.password;
        status.textContent = draft.enabled
          ? "Proxy settings saved; they take effect on the next outbound request. Test the connection for suggestions."
          : "Proxy disabled; outbound requests connect directly";
        status.className = "success";
      }
    } catch (error) {
      if (error.name !== "AbortError") {
        status.textContent = error.message;
        status.className = "error";
        status.setAttribute("role", "alert");
      }
    } finally {
      busy = false;
      upload.value = "";
      sync();
    }
  };
  save.addEventListener("click", () => action("save"));
  test.addEventListener("click", () => action("test"));
  uploadButton.addEventListener("click", () => upload.click());
  upload.addEventListener("change", () => {
    const file = upload.files?.[0];
    if (file) action("upload", file);
  });
  remove.addEventListener("click", () => action("remove"));
  sync();
  return node;
}
