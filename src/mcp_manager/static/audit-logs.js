import {
  el,
  api,
  button,
  field,
  selectField,
  dialog,
  formDialog,
  pretty,
  date,
  route,
  navigate,
  title,
  tablePage,
  jobDialog,
  directDownload,
} from "./core.js";

const labels = {
  "identity.login": "Sign in",
  "identity.login_failed": "Sign-in failed",
  "identity.logout": "Sign out",
  "identity.register": "Register account",
  "identity.session.revoke": "Session revoked",
  "token.create": "Create token",
  "token.update": "Update token",
  "token.delete": "Delete token",
  "token.rotate": "Rotate token",
  "token.secret.reveal": "View token",
  "user.create": "Create user",
  "user.update": "Update user",
  "user.delete": "Delete user",
  "user.role_change": "Change role",
  "user.batch": "Bulk manage users",
  "mcp.create": "Create service",
  "mcp.update": "Update service",
  "mcp.delete": "Delete service",
  "mcp.start": "Start service",
  "mcp.stop": "Stop service",
  "mcp.refresh": "Refresh catalogue",
  "lease.disconnect": "Disconnect lease",
  "mcp.proposal.submit": "Submit proposal",
  "mcp.proposal.configure": "Configure proposal",
  "mcp.proposal.approve": "Approve proposal",
  "mcp.proposal.reject": "Reject proposal",
  "mcp.proposal.delete": "Delete proposal",
  "settings.update": "Update system settings",
  "audit.delete": "Purge audit records",
  "audit.clear": "Clear audit records",
  "audit.clear_auto": "Automatic retention purge",
  "audit.export": "Export audit records",
  "audit.rebuild": "Rebuild audit index",
  "logs.delete": "Purge call logs",
  "logs.export": "Export call logs",
  "logs.rebuild": "Rebuild log index",
};
const categories = {
  identity: "Authentication",
  token: "Access tokens",
  user: "User permissions",
  mcp: "MCP services",
  settings: "System settings",
  oauth: "OAuth",
  lease: "Connection management",
  logs: "Call logs",
  audit: "Audit management",
  storage: "Storage governance",
  maintenance: "System maintenance",
  update: "Version updates",
};
const results = {
  success: "Success",
  failure: "Failure",
  pending: "In progress",
  unknown: "Unknown",
};
const actors = { user: "User", system: "System", anonymous: "Signed-out user" };
const sources = {
  web: "Console",
  gateway: "Gateway",
  system: "System",
  cli: "Command line",
  unknown: "Historical record",
};
const fieldNames = {
  title: "Site name",
  role: "Role",
  disabled: "Enabled status",
  scope_mode: "Authorisation scope",
  mcp_ids: "Authorised services",
  log_retention_days: "Call log retention days",
  audit_log_retention_days: "Audit log retention days",
  enable_resource_tools: "Resource tools",
  enable_mcp_proposal: "Proposal permission",
  exposeNativeResources: "Native resource list",
};
const stopReasons = {
  idle_timeout: "Idle reclaim",
  lease_expired: "No references after lease expiry",
  lease_released: "No references after lease release",
  unreferenced: "No lease references",
  lease_timeout: "Released on lease timeout",
  bridge_heartbeat_timeout: "Bridge heartbeat timeout",
  capacity_eviction: "Instance capacity reclaim",
  credential_changed: "Credentials changed",
  configuration_changed: "Configuration changed",
  permission_revoked: "Permission revoked",
  shutdown: "Gateway shutdown",
  connection_error: "Downstream connection error",
  stop_requested: "Stop instance",
};
const size = (value) =>
  value < 1024
    ? value + " B"
    : value < 1048576
      ? (value / 1024).toFixed(1) + " KiB"
      : (value / 1048576).toFixed(1) + " MiB";
const cellText = (value, className = "") =>
  el(
    "span",
    { class: "audit-cell-text " + className, title: String(value ?? "—") },
    value ?? "—",
  );
const outcome = (value) =>
  el(
    "span",
    {
      class:
        "badge " +
        (value === "success" ? "good" : value === "failure" ? "bad" : "blue"),
    },
    results[value] || value,
  );
const localInput = (value) =>
  value
    ? new Date(
        new Date(value).getTime() - new Date().getTimezoneOffset() * 60000,
      )
        .toISOString()
        .slice(0, 16)
    : "";
function summary(row) {
  let data;
  try {
    data = JSON.parse(row.summary);
  } catch {
    return row.summary || "—";
  }
  const fields = data.changed_fields || Object.keys(data.changes || {});
  if (fields.length)
    return (
      "Changed: " +
      fields
        .map((key) => fieldNames[key] || key)
        .slice(0, 5)
        .join(", ") +
      (fields.length > 5 ? " etc." : "")
    );
  if (row.action === "mcp.refresh" && data.trigger === "scheduled") {
    if (row.result === "failure")
      return (
        "Refresh failed: " +
        (data.reason_code || data.error_type || "unknown reason") +
        (data.cache_stale ? " · previous catalogue kept" : "")
      );
    if (row.result !== "success")
      return data.reason_code === "cancelled"
        ? "Refresh cancelled"
        : "Refresh result unknown";
    return (
      "Scheduled refresh · tools " +
      (data.tool_count ?? 0) +
      " · resources " +
      (data.resource_count ?? 0) +
      " · prompts " +
      (data.prompt_count ?? 0) +
      " · templates " +
      (data.template_count ?? 0)
    );
  }
  if (row.action === "mcp.stop" && data.instance_id)
    return (
      (stopReasons[data.reason_code] || data.reason_code || "Stop instance") +
      " · instance " +
      data.instance_id.slice(0, 8) +
      (data.lease_id ? " · lease " + data.lease_id.slice(0, 8) : "")
    );
  if (row.action === "lease.disconnect" && stopReasons[data.reason_code]) {
    const count = data.instance_count ?? data.instance_ids?.length;
    return (
      stopReasons[data.reason_code] +
      (count !== undefined ? " · " + count + " related instance(s)" : "")
    );
  }
  if (data.phase)
    return (
      ({ started: "Started", completed: "Completed", recovered: "Recovered" }[
        data.phase
      ] || data.phase) +
      (data.count !== undefined ? " · " + data.count + " record(s)" : "")
    );
  if (data.count !== undefined) return data.count + " record(s) affected";
  return data.reason_code || data.error_type || "—";
}
function confirm(message, action) {
  return new Promise((resolve) => {
    let success = false;
    const popup = formDialog(
      "Confirm action",
      [el("p", {}, message)],
      async () => {
        success = (await action()) !== false;
      },
      { saveLabel: "Confirm" },
    );
    popup.addEventListener("close", () => resolve(success), { once: true });
  });
}

export async function auditLogs(main, signal) {
  main.classList.add("audit-page");
  const [initial, registered] = await Promise.all([
    api("/audit-logs/status", { signal }),
    api("/audit-logs/actions", { signal }),
  ]);
  const p = route().params,
    query = new URLSearchParams(p);
  query.delete("page");
  query.delete("page_size");
  const status = el("section", {
    class: "card audit-overview",
    "aria-label": "Audit log overview",
  });
  const renderStatus = (value) => {
    status.replaceChildren(
      el(
        "div",
        { class: "audit-volume" },
        el("strong", {}, value.events.toLocaleString()),
        el("span", { class: "muted" }, "records"),
        el(
          "span",
          { class: "muted" },
          "· " + value.files + " file(s) · " + size(value.bytes),
        ),
      ),
      el(
        "div",
        { class: "audit-retention" },
        el(
          "span",
          {},
          value.retention_days
            ? "Keeping the last " + value.retention_days + " days"
            : "Retained indefinitely",
        ),
        button("Retention policy", () => navigate("settings")),
      ),
    );
    if (
      value.write_failures ||
      value.index_failures ||
      value.skipped_records ||
      value.pending_deletions
    )
      status.append(
        el(
          "p",
          { class: "notice", role: "status" },
          "Log diagnostics (cumulative for this process): " +
            value.write_failures +
            " write failure(s), " +
            value.index_failures +
            " index failure(s), " +
            value.skipped_records +
            " skipped malformed record(s), " +
            value.pending_deletions +
            " pending recovery purge(s). " +
            (value.consecutive_write_failures
              ? value.consecutive_write_failures +
                " consecutive write failure(s) currently. "
              : value.write_failures && value.last_write_success_at
                ? "Subsequent writes have recovered. "
                : "") +
            (value.last_error
              ? "Latest reason: " +
                value.last_error.reason +
                ", phase: " +
                value.last_error.phase +
                ". "
              : "") +
            "See More actions for diagnostics.",
        ),
      );
  };
  renderStatus(initial);
  const updateStatus = async () =>
    renderStatus(await api("/audit-logs/status", { signal }));
  let reload = async () => {},
    matching = 0;
  const execute = async (path, options) => {
    const result = await jobDialog(await api(path, options), {
      autoCloseOnSuccess: true,
    });
    await updateStatus();
    await reload();
    return result?.status === "completed";
  };
  const filteredDelete = () =>
    confirm(
      "Permanently delete the " +
        matching +
        " audit record(s) matching the current filters? The trace of this purge and records added after submission will be kept.",
      () =>
        execute("/audit-logs/delete", {
          method: "POST",
          body: {
            ids: null,
            filters: Object.fromEntries(query),
            confirm: true,
          },
        }),
    );
  const more = button("More actions", () => {
    const actions = el("div", { class: "stack" }),
      popup = dialog("Audit log actions", actions);
    // Scope light-dismiss to this action chooser; editing/confirmation forms keep
    // their existing explicit close and save behavior.
    popup.addEventListener("click", (event) => {
      if (event.target !== popup) return;
      const box = popup.getBoundingClientRect();
      if (
        event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom
      )
        popup.close();
    });
    const choose = (action) => () => {
      popup.close();
      return action();
    };
    actions.append(
      button(
        "View log status",
        choose(async () =>
          dialog(
            "Audit log status",
            el("pre", {}, pretty(await api("/audit-logs/status"))),
          ),
        ),
      ),
      button(
        "Rebuild audit index",
        choose(() =>
          confirm(
            "Rebuild the query index from the raw audit logs? Log records will be kept.",
            () => execute("/audit-logs/rebuild", { method: "POST" }),
          ),
        ),
      ),
      button(
        "Clear audit records",
        choose(() =>
          confirm(
            "Permanently clear all current audit records? The trace of this clear operation will be kept.",
            () => execute("/audit-logs?confirm=true", { method: "DELETE" }),
          ),
        ),
        "danger",
      ),
    );
  });
  main.append(
    title(
      "Audit logs",
      "Trace key operations by users and the system on services, tokens, permissions and configuration.",
      [
        button("Export JSON", () =>
          directDownload(
            "/audit-logs/export?" +
              new URLSearchParams({
                ...Object.fromEntries(query),
                format: "json",
              }),
            "audit-logs.json",
          ),
        ),
        button("Export CSV", () =>
          directDownload(
            "/audit-logs/export?" +
              new URLSearchParams({
                ...Object.fromEntries(query),
                format: "csv",
              }),
            "audit-logs.csv",
          ),
        ),
        more,
      ],
    ),
    status,
  );
  const advanced = el("form", { class: "form-grid audit-filters" }),
    fields = [];
  for (const [key, label, type] of [
    ["from_time", "Start time", "datetime-local"],
    ["to_time", "End time", "datetime-local"],
    ["username", "Operator", "text"],
    ["user_id", "User ID", "text"],
    ["target_type", "Object type", "text"],
    ["target_id", "Object ID", "text"],
    ["ip", "IP address", "text"],
  ]) {
    const f = field(
      label,
      type === "datetime-local" ? localInput(p.get(key)) : p.get(key) || "",
      type,
    );
    f.input.setAttribute("aria-label", label);
    fields.push([key, f.input]);
    advanced.append(f.node);
  }
  for (const [key, label, options] of [
    [
      "action",
      "Specific action",
      (registered.items || []).map((item) => [
        item.action,
        (labels[item.action] || item.action) + " · " + item.action,
      ]),
    ],
    ["actor_type", "Actor type", Object.entries(actors)],
    ["source", "Operation source", Object.entries(sources)],
  ]) {
    const f = selectField(label, p.get(key) || "", [["", "All"], ...options]);
    fields.push([key, f.input]);
    advanced.append(f.node);
  }
  advanced.append(
    el(
      "div",
      { class: "actions" },
      el("button", { type: "submit", class: "primary" }, "Apply filters"),
      button("Reset filters", () => navigate("audit-logs")),
    ),
  );
  advanced.onsubmit = (event) => {
    event.preventDefault();
    const next = new URLSearchParams(p);
    for (const [key, input] of fields) {
      if (input.value)
        next.set(
          key,
          key.endsWith("_time")
            ? new Date(input.value).toISOString()
            : input.value,
        );
      else next.delete(key);
    }
    next.set("page", "1");
    navigate("audit-logs", next);
  };
  main.append(
    el(
      "details",
      { class: "card audit-advanced" },
      el("summary", {}, "Advanced filters"),
      advanced,
    ),
  );
  const showDetail = async (row) => {
    const data = await api("/audit-logs/" + encodeURIComponent(row.event_id));
    const facts = el("dl", { class: "audit-detail-facts" });
    for (const [label, value] of [
      ["Time", date(data.timestamp)],
      ["Operator", data.username || actors[data.actor_type] || data.user_id],
      ["User ID", data.user_id],
      ["Object ID", data.target_id],
      ["Action", labels[data.action] || data.action],
      ["Result", results[data.result]],
      ["Object", data.target_name || data.target_id],
      ["Source", sources[data.source] || data.source],
      ["IP", data.ip],
      ["Event ID", data.event_id],
      ["Request ID", data.request_id],
    ])
      facts.append(
        el("div", {}, el("dt", {}, label), el("dd", {}, value || "—")),
      );
    dialog(
      "Audit details",
      el(
        "div",
        { class: "stack" },
        facts,
        el("h3", {}, "Operation details"),
        el("pre", {}, pretty(data.details)),
      ),
    );
  };
  const removeSelected = (ids) =>
    confirm(
      "Permanently delete the " +
        ids.length +
        " selected audit record(s)? This operation will be traced.",
      async () => {
        for (let start = 0; start < ids.length; start += 500) {
          if (
            !(await execute("/audit-logs/delete", {
              method: "POST",
              body: { ids: ids.slice(start, start + 500) },
            }))
          )
            return false;
        }
        return true;
      },
    );
  reload = await tablePage(main, {
    path: "/audit-logs",
    signal,
    onData: (data) => {
      matching = data.total;
    },
    columns: [
      ["Time", (row) => cellText(date(row.timestamp), "audit-time")],
      [
        "Operator",
        (row) =>
          el(
            "div",
            {},
            cellText(row.username || actors[row.actor_type] || "Unknown"),
            cellText(sources[row.source] || row.source, "subtext"),
          ),
      ],
      [
        "Action",
        (row) =>
          el(
            "div",
            {},
            cellText(labels[row.action] || row.action),
            cellText(row.action, "subtext audit-action-code"),
          ),
      ],
      [
        "Object",
        (row) =>
          el(
            "div",
            { class: "audit-target" },
            cellText(row.target_name || row.target_type || "—"),
            cellText(row.target_id || "", "subtext"),
          ),
      ],
      ["Result", (row) => outcome(row.result)],
      ["IP", (row) => cellText(row.ip)],
      [
        "Summary",
        (row) => {
          const text = summary(row);
          return el("span", { class: "audit-summary", title: text }, text);
        },
      ],
    ],
    filters: [
      ["category", "Category", Object.entries(categories)],
      ["result", "Result", Object.entries(results)],
    ],
    actions: [button("Delete all matching", filteredDelete, "danger")],
    rowActions: (row) => [button("Details", () => showDetail(row))],
    bulk: [["Delete selected", removeSelected]],
  });
}
