import {
  el,
  api,
  button,
  toast,
  field,
  check,
  formDialog,
  detail,
  badge,
  date,
  route,
  navigate,
  title,
  tablePage,
} from "./core.js";

const outcomeLabels = {
  stopped: "Stopped",
  draining: "Waiting for calls to drain",
  shared: "Shared references remain",
  kept_alive: "Kept resident",
};
const statusLabels = {
  active: "In use",
  idle: "Idle",
  expiring: "Expiring soon",
  expired: "Expired",
};
function confirm(message, action) {
  return new Promise((resolve) => {
    let done = false;
    const popup = formDialog(
      "Confirm action",
      [el("p", { class: "danger" }, message)],
      async () => {
        await action();
        done = true;
      },
      { saveLabel: "Confirm" },
    );
    popup.addEventListener("close", () => resolve(done), { once: true });
  });
}
function resultView(results) {
  return results.map((r) => ({
    ...r,
    instances: (r.instances || []).map((i) => ({
      ...i,
      outcome: outcomeLabels[i.outcome] || i.outcome,
    })),
  }));
}
function optionsFor(root, label, values, initialValue = "") {
  const input = root.querySelector('select[aria-label="' + label + '"]');
  if (!input) return;
  const value =
      input.dataset.options === undefined
        ? initialValue || input.value
        : input.value,
    options = [["", "All " + label], ...values];
  if (value && !options.some((x) => x[0] === value))
    options.push([value, value]);
  const signature = JSON.stringify(options);
  if (input.dataset.options === signature) return;
  input.replaceChildren(
    ...options.map(([id, name]) => el("option", { value: id }, name)),
  );
  input.value = value;
  input.dataset.options = signature;
}
const localTime = (value) => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return (
    d.getFullYear() +
    "-" +
    pad(d.getMonth() + 1) +
    "-" +
    pad(d.getDate()) +
    "T" +
    pad(d.getHours()) +
    ":" +
    pad(d.getMinutes())
  );
};

function instanceCell(instances = []) {
  const many = instances.length > 3;
  return el(
    "div",
    { class: "lease-instance-cell" },
    el(
      "div",
      {
        class: "lease-instances",
        tabindex: many ? "0" : null,
        role: many ? "region" : null,
        "aria-label": many
          ? "Referenced MCP instances; scroll vertically"
          : null,
      },
      instances.length
        ? instances.map((i) =>
            el(
              "div",
              { class: "lease-instance-entry" },
              el(
                "span",
                { class: "lease-instance-name", title: i.name || i.server_id },
                i.name || i.server_id,
              ),
              el(
                "span",
                { class: "subtext" },
                i.isolation +
                  " · " +
                  i.phase +
                  " · " +
                  i.lease_count +
                  " shared reference(s) · " +
                  i.in_flight +
                  " instance call(s)",
              ),
            ),
          )
        : el("span", { class: "muted" }, "Not bound / not started"),
    ),
    instances.length >= 3
      ? el(
          "span",
          { class: "lease-instance-hint muted" },
          instances.length +
            " instance(s) in total" +
            (many ? " · scroll to view" : ""),
        )
      : null,
  );
}
export async function leases(main, signal, actor) {
  const isAdmin = actor.role === "admin",
    params = route().params;
  let reload = async () => {},
    latestUsers = [],
    busy = false;
  const paused = check("Pause auto-refresh", false),
    error = el("p", { class: "error", role: "status", hidden: true });
  main.append(
    title("Connection management", "View and manage active MCP call leases", [
      button("Refresh", () => reload(), "primary"),
      paused.node,
    ]),
    el(
      "p",
      { class: "muted" },
      "Disconnecting releases the lease and closes the associated sessions. Unreferenced on-demand instances are reclaimed; resident instances may be kept. Calls already sent may still complete, and the client can reconnect afterwards.",
    ),
    error,
  );
  const advanced = el("form", { class: "card form-grid" });
  const times = [
    ["touched_from", "Heartbeat start time"],
    ["touched_to", "Heartbeat end time"],
  ].map(([key, label]) => {
    const f = field(label, localTime(params.get(key)), "datetime-local");
    advanced.append(f.node);
    return [key, f.input];
  });
  advanced.append(el("button", { type: "submit" }, "Apply time filter"));
  advanced.onsubmit = (e) => {
    e.preventDefault();
    const q = new URLSearchParams(params);
    for (const [k, input] of times) {
      if (input.value) q.set(k, new Date(input.value).toISOString());
      else q.delete(k);
    }
    q.set("page", "1");
    navigate("leases", q);
  };
  main.append(
    el("details", {}, el("summary", {}, "Heartbeat time range"), advanced),
  );
  const disconnect = async (row) => {
    const other = row.user_id !== actor.id;
    const message =
      (other ? "This is " + row.username + "'s lease (not yours). " : "") +
      "Disconnect lease " +
      row.id +
      "? On-demand instances with no remaining references will be reclaimed; calls in progress may still complete.";
    return confirm(message, async () => {
      busy = true;
      try {
        const result = await api(
          "/leases/" + encodeURIComponent(row.id) + "/disconnect",
          { method: "POST" },
        );
        detail("Disconnect result", resultView([result]));
        toast(
          result.ok
            ? "Lease released; check the instance results"
            : "Some operations did not complete; check the results",
          result.ok ? "success" : "warning",
        );
        await reload();
      } finally {
        busy = false;
      }
    });
  };
  const batch = (ids) =>
    confirm(
      "Disconnect the " +
        ids.length +
        " selected lease(s)? " +
        (isAdmin
          ? "This may include other users' leases; check the user filter. Currently visible users: " +
            latestUsers.map((x) => x.username).join(", ") +
            ". "
          : "") +
        "Calls in progress may still complete.",
      async () => {
        busy = true;
        try {
          const results = [];
          for (let offset = 0; offset < ids.length; offset += 200) {
            const batch = ids.slice(offset, offset + 200);
            try {
              const data = await api("/leases/batch", {
                method: "POST",
                body: { lease_ids: batch },
              });
              results.push(...data.results);
            } catch {
              results.push(
                ...batch.map((lease_id) => ({
                  lease_id,
                  ok: false,
                  error: "outcome_unknown",
                  message:
                    "The request was not confirmed as complete; refresh to check the actual state. It will not be retried.",
                })),
              );
              results.push(
                ...ids
                  .slice(offset + 200)
                  .map((lease_id) => ({
                    lease_id,
                    ok: false,
                    error: "not_submitted",
                  })),
              );
              break;
            }
          }
          detail("Disconnect result", resultView(results));
        } finally {
          busy = false;
        }
      },
    );
  const table = await tablePage(main, {
    path: "/leases",
    signal,
    pollInterval: 5000,
    pollEnabled: () => !paused.input.checked && !busy,
    pruneSelection: true,
    onPollError: (e) => {
      error.hidden = !e;
      error.textContent = e
        ? "Refresh failed; showing the last snapshot: " + e.message
        : "";
    },
    onData: (data) => {
      latestUsers = data.user_refs || [];
      optionsFor(
        main,
        "MCP",
        (data.mcp_refs || []).map((x) => [x.mcp_id, x.mcp_name]),
        params.get("mcp_id") || "",
      );
      if (isAdmin)
        optionsFor(
          main,
          "Users",
          latestUsers.map((x) => [x.user_id, x.username]),
          params.get("user_id") || "",
        );
    },
    columns: [
      [
        "Lease ID",
        (r) =>
          el(
            "div",
            {},
            el("span", { class: "code", title: r.id }, r.id.slice(0, 8)),
            button("Copy ID", async () => {
              await navigator.clipboard.writeText(r.id);
              toast("ID copied");
            }),
          ),
      ],
      [
        "Caller",
        (r) =>
          el(
            "div",
            {},
            r.username,
            el("span", { class: "subtext" }, r.token_name || "No token name"),
            isAdmin && r.user_id !== actor.id
              ? el("span", { class: "subtext danger" }, "Another user's lease")
              : null,
          ),
      ],
      ["Referenced MCP / instances", (r) => instanceCell(r.instances)],
      ["Type", (r) => badge(r.kind)],
      [
        "Status",
        (r) =>
          el(
            "div",
            {
              class: "lease-activity",
              title:
                "Current executions is an instantaneous value. The total counts only downstream business calls dispatched by this lease (including failed attempts); catalogue searches and maintenance refreshes are excluded. It resets when the lease is released or the gateway restarts.",
            },
            el(
              "div",
              { class: "lease-activity-summary" },
              badge(statusLabels[r.status] || r.status),
              el(
                "span",
                { class: "subtext" },
                "Total downstream calls: " + (r.call_count || 0),
              ),
            ),
            el(
              "span",
              { class: "subtext" },
              "Executing " +
                (r.in_flight || 0) +
                " · awaiting dispatch " +
                (r.queued_calls || 0),
            ),
            el(
              "span",
              { class: "subtext" },
              r.last_call_at
                ? "Last call " + date(r.last_call_at)
                : "No downstream calls yet",
            ),
          ),
      ],
      [
        "Heartbeat time",
        (r) =>
          el(
            "div",
            {},
            date(r.touched_at),
            el(
              "span",
              { class: "subtext" },
              Math.floor(r.idle_seconds || 0) + " s ago",
            ),
          ),
      ],
      [
        "Heartbeat end time",
        (r) =>
          el(
            "div",
            {},
            r.expires_in == null ? "Never expires" : date(r.expires_at),
            r.expires_in != null
              ? el(
                  "span",
                  { class: "subtext" },
                  r.expired
                    ? "Expired"
                    : "in " + Math.ceil(r.expires_in) + " s",
                )
              : null,
            r.kind === "bridge" && r.bridge_disconnect_at
              ? el(
                  "span",
                  { class: "subtext" },
                  "Bridge lost-contact deadline: " +
                    date(r.bridge_disconnect_at) +
                    " · " +
                    r.bridge_missed_heartbeats +
                    " missed",
                )
              : r.kind === "bridge" &&
                  r.bridge_heartbeat_detection_enabled === false
                ? el(
                    "span",
                    { class: "subtext" },
                    "Bridge lost-contact detection disabled",
                  )
                : null,
          ),
      ],
      ["Created", (r) => date(r.created_at)],
    ],
    filters: [
      ...(isAdmin ? [["user_id", "Users", []]] : []),
      ["mcp_id", "MCP", []],
      [
        "kind",
        "Type",
        [
          ["agent", "agent"],
          ["bridge", "bridge"],
          ["retention", "retention"],
        ],
      ],
      ["status", "Status", Object.entries(statusLabels)],
      [
        "sort",
        "Sort",
        [
          ["touched_desc", "Most recently active"],
          ["created_desc", "Most recently created"],
          ["ttl_asc", "Expiring soonest"],
          ["in_flight_desc", "Most current executions"],
        ],
      ],
    ],
    rowActions: (r) => [
      button("Details", async () =>
        detail(
          "Lease details",
          await api("/leases/" + encodeURIComponent(r.id), { signal }),
        ),
      ),
      button("Disconnect", () => disconnect(r), "danger"),
    ],
    bulk: [["Bulk disconnect", batch]],
  });
  reload = table;
}
