import { el, field, selectField } from "./core.js";
import { cimdFields } from "./cimd-fields.js";

const runtimeFields = [
  "access_token",
  "refresh_token",
  "expires_at",
  "expires_in",
  "id_token",
  "token_type",
  "granted_scope",
  "client_secret_expires_at",
  "client_id_issued_at",
  "registration_access_token",
];
export function oauthFields(
  initial = {},
  { secretsVisible = false, allowAutomatic = true } = {},
) {
  let selected = initial.auth_mode;
  if (selected === "manual") selected = "pre_registration";
  else if (selected === "auto")
    selected =
      initial.allow_dcr === true ? "prefer_cimd_fallback_dcr" : "cimd_only";
  else if (selected === "dcr") selected = "dcr_only";
  else if (!selected)
    selected =
      initial.client_id || initial.authorization_url || initial.token_url
        ? "pre_registration"
        : "prefer_cimd_fallback_dcr";
  if (!allowAutomatic) selected = "pre_registration";
  const mode = selectField("OAuth client registration method", selected, [
    ["pre_registration", "Pre-registered (manual Client ID / Secret)"],
    ...(allowAutomatic
      ? [
          [
            "prefer_cimd_fallback_dcr",
            "Automatic (prefer CIMD, fall back to DCR)",
          ],
          ["cimd_only", "Automatic (CIMD only)"],
          ["dcr_only", "Automatic (DCR only)"],
        ]
      : []),
  ]);
  const modeHelp = el(
    "details",
    { class: "span2 oauth-mode-help" },
    el("summary", {}, "Registration method notes"),
    el(
      "div",
      { class: "stack muted", style: "gap:0" },
      ...[
        "Pre-registered: manually enter the Client ID / Secret already registered with the target service. No automatic registration is attempted.",
        "CIMD: uses a public HTTPS metadata URL as the client identifier. MMG can host it, or you can publish static JSON separately so MMG stays on the local machine or internal network.",
        "DCR: dynamic client registration. MMG registers directly with the server and obtains a Client ID/Secret. No public address is needed.",
        "Automatic (prefer CIMD, fall back to DCR) (default): tries CIMD first, and falls back to DCR if prerequisites are not met or the server explicitly rejects the client/metadata.",
        "Automatic (CIMD only): uses CIMD only. Fails with an error and does not fall back.",
        "Automatic (DCR only): uses DCR only and does not try CIMD.",
        'If the authorisation page reports an error without calling back to MMG, the failure cannot be detected automatically. Switch to "Automatic (DCR only)" and retry. User denial, state validation failures and token request timeouts do not fall back automatically.',
        "Some servers, such as Figma, may require a specific client_name or callback path. Adjust as the server requires.",
      ].map((text) => el("small", {}, text)),
    ),
  );
  const id = field(
      "Client ID",
      initial.client_id || "",
      "text",
      "Required in pre-registered mode.",
    ),
    secret = field(
      "Client Secret",
      initial.client_secret || "",
      secretsVisible ? "text" : "password",
      "Optional: public clients can leave this blank and use PKCE.",
    ),
    name = field(
      "Client name (client_name)",
      initial.client_name || "Codex",
      "text",
      "Used for externally hosted CIMD metadata and DCR registration. Defaults to Codex; required for DCR registration. This does not confer Codex identity, and the server may not accept it.",
    );
  const method = selectField(
    "Token endpoint authentication method",
    initial.token_endpoint_auth_method || "",
    [
      ["", "Automatic"],
      ["none", "none (public client)"],
      ["client_secret_basic", "client_secret_basic"],
      ["client_secret_post", "client_secret_post"],
    ],
  );
  const automatic = el("div", { class: "stack span2" }, name.node);
  const manual = el("div", { class: "form-grid span2" }, id.node, secret.node);
  const methodHelp = el(
    "p",
    { class: "muted span2" },
    "With automatic selection, the method is negotiated based on server capabilities. Secrets returned by DCR are stored encrypted. CIMD supports only none: choosing a Secret method makes the prefer-CIMD mode fall back to DCR, and CIMD-only mode reports an incompatibility.",
  );
  for (const [label, f] of [
    ["Client ID", id],
    ["Client Secret", secret],
    ["Client name (client_name)", name],
  ])
    f.input.setAttribute("aria-label", label);
  const endpoints = {};
  for (const [key, label] of [
    ["authorization_url", "Authorisation URL"],
    ["token_url", "Token URL"],
    ["registration_url", "Registration URL"],
    ["issuer_url", "Issuer URL"],
  ]) {
    const f = field(
      label,
      initial[key] || "",
      "url",
      "Optional. Server discovery is preferred; enter the endpoint manually if discovery is unavailable.",
    );
    f.input.setAttribute("aria-label", label);
    endpoints[key] = f;
  }
  const callback = selectField(
    "OAuth callback path",
    initial.callback_path || "/api/v1/oauth/callback",
    [
      ["/api/v1/oauth/callback", "/api/v1/oauth/callback (default)"],
      ["/callback", "/callback"],
    ],
  );
  callback.node.append(
    el(
      "small",
      {},
      "OAuth callback path. Most services use the default /api/v1/oauth/callback. Some remote MCP services, such as Figma, require /callback. If authorisation reports invalid_redirect_uri, switch to /callback and retry.",
    ),
  );
  const scopes = field(
    "Scopes (space-separated)",
    Array.isArray(initial.scopes)
      ? initial.scopes.join(" ")
      : initial.scopes || "",
    "text",
    el(
      "span",
      {},
      "Declares the permission scopes to request. Separate multiple scopes with spaces (e.g. read write mcp:connect).",
      el("br"),
      "If left blank, scopes are determined from server discovery. Remote MCP services such as Figma usually use mcp:connect.",
    ),
  );
  scopes.input.setAttribute("aria-label", "Scopes (space-separated)");
  const cimd = cimdFields(initial, {
    callback: callback.input,
    mode: mode.input,
    clientName: name.input,
  });
  function sync(clear = false) {
    const auto = mode.input.value !== "pre_registration",
      dcr = ["prefer_cimd_fallback_dcr", "dcr_only"].includes(mode.input.value);
    if (clear && auto) {
      id.input.value = "";
      secret.input.value = "";
    }
    if (dcr && !name.input.value) name.input.value = "Codex";
    manual.hidden = auto;
    automatic.hidden = !auto;
    id.input.required = !auto;
    secret.input.required = false;
    name.input.required = dcr;
    id.input.disabled = auto;
    secret.input.disabled = auto;
    name.input.disabled = !auto;
    cimd.sync();
  }
  mode.input.addEventListener("change", () => sync(true));
  sync();
  const node = el(
    "div",
    { class: "form-grid span2 oauth-fields" },
    mode.node,
    modeHelp,
    manual,
    automatic,
    method.node,
    methodHelp,
    ...Object.values(endpoints).map((f) => f.node),
    callback.node,
    scopes.node,
    cimd.node,
  );
  return {
    node,
    value(validate = true) {
      const auth = { ...initial, type: "oauth", auth_mode: mode.input.value };
      for (const key of [
        ...runtimeFields,
        "client_id",
        "client_secret",
        "client_name",
        "allow_dcr",
        "token_endpoint_auth_method",
        "callback_path",
        ...Object.keys(endpoints),
      ])
        delete auth[key];
      if (mode.input.value === "pre_registration") {
        if (validate && !id.input.value.trim())
          throw new Error("Client ID is required in pre-registered mode");
        auth.client_id = id.input.value.trim();
        if (secret.input.value) auth.client_secret = secret.input.value;
      } else if (
        ["prefer_cimd_fallback_dcr", "dcr_only"].includes(mode.input.value)
      ) {
        if (validate && !name.input.value.trim())
          throw new Error("Client name is required for DCR registration");
        auth.client_name = name.input.value.trim();
      } else if (mode.input.value === "cimd_only") {
        auth.client_name = name.input.value.trim() || "Codex";
      }
      if (method.input.value)
        auth.token_endpoint_auth_method = method.input.value;
      if (callback.input.value !== "/api/v1/oauth/callback")
        auth.callback_path = callback.input.value;
      for (const [key, f] of Object.entries(endpoints))
        if (f.input.value.trim()) auth[key] = f.input.value.trim();
      for (const key of Object.keys(auth))
        if (key.startsWith("cimd_")) delete auth[key];
      Object.assign(auth, cimd.value(validate));
      auth.scopes = scopes.input.value.split(/[ ,]+/).filter(Boolean);
      return auth;
    },
  };
}
