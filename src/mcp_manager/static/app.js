import {
  $,
  el,
  icon,
  pretty,
  api,
  button,
  toast,
  run,
  field,
  selectField,
  check,
  jsonField,
  dialog,
  formDialog,
  detail,
  download,
  directDownload,
  badge,
  date,
  route,
  navigate,
  title,
  loading,
  empty,
  allPages,
  jobDialog,
  tablePage,
  resetTableSelection,
  capabilitySummary,
  cacheInfo,
  pagedList,
  tabPanels,
  enableTableDragging,
} from "./core.js";
import {
  mcpEditor,
  proposalEditor,
  mcpTools,
  mcpImport,
  oauthDialog,
  credentialDialog,
  credentialStateLabel,
} from "./mcps.js";
import { embeddingSettings } from "./search-settings.js";
import { storageSettings } from "./storage-settings.js";
import { auditLogs } from "./audit-logs.js";
import { leases as connectionLeases } from "./leases.js";
import { capabilityBrowser } from "./capability-browser.js";
import { translationSettings } from "./translation-settings.js";
import { outboundSettings } from "./outbound-settings.js";
import {
  DEFAULT_TRANSLATION_CONFIG,
  normalizeTranslationConfig,
  applyTranslation,
  disableTranslation,
  preferredTranslationTarget,
} from "./translation.js";
import {
  initializeTheme,
  toggleTheme as theme,
  topActions,
} from "./shell-controls.js";
let me,
  bootstrap,
  abort,
  refreshTimer,
  selectionPage,
  translationConfig = normalizeTranslationConfig(DEFAULT_TRANSLATION_CONFIG);
const nav = [
  ["dashboard", "Dashboard", "grid"],
  ["mcps", "MCP services", "server", true],
  ["proposals", "MCP approvals", "approval", true],
  ["tokens", "Access tokens", "key"],
  ["leases", "Connections", "link"],
  ["logs", "Call logs", "logs"],
  ["audit-logs", "Audit logs", "audit", true],
  ["users", "Users", "users", true],
  ["profile", "Profile", "user"],
  ["settings", "Settings", "settings", true],
];
const admin = () => me?.role === "admin";
const refresh = () => render();
function formAction(title, fields, action, options = {}) {
  return new Promise((resolve) => {
    let success = false;
    const popup = formDialog(
      title,
      fields,
      async () => {
        success = (await action()) !== false;
      },
      options,
    );
    popup.addEventListener("close", () => resolve(success), { once: true });
  });
}
const ask = (message, action) =>
  formAction("Confirm action", [el("p", {}, message)], action, {
    saveLabel: "Confirm",
  });
async function batchResults(path, ids, values) {
  const results = [];
  for (let offset = 0; offset < ids.length; offset += 500) {
    const batch = ids.slice(offset, offset + 500),
      value = await api(path, {
        method: "POST",
        body: { ...values, ids: batch },
      });
    results.push(...(value.results || [{ ids: batch, ...value }]));
  }
  detail("Batch results", results);
  return results.every((item) => item.ok !== false);
}
async function batchJobs(path, ids, values = {}, options = {}) {
  for (let offset = 0; offset < ids.length; offset += 500) {
    toast(
      "Submitting batch " +
        (Math.floor(offset / 500) + 1) +
        " / " +
        Math.ceil(ids.length / 500),
    );
    const result = await jobDialog(
      await api(path, {
        method: "POST",
        body: { ...values, ids: ids.slice(offset, offset + 500) },
      }),
      options,
    );
    if (
      !result ||
      !["completed", "complete", "done", "success"].includes(result.status)
    ) {
      toast("Not all operations completed; check the job details", "fail");
      return false;
    }
  }
  return true;
}
initializeTheme();
let menuReturn = null,
  mobileNav = "hidden";
const mobile = () => matchMedia("(max-width:720px)").matches;
function syncNavigation() {
  const small = mobile(),
    collapsed = small
      ? mobileNav === "rail"
      : localStorage.getItem("mcp-sidebar") === "collapsed",
    expanded = small && mobileNav === "expanded";
  document.body.dataset.mobileNav = mobileNav;
  document.body.classList.toggle("sidebar-collapsed", collapsed);
  document.body.classList.toggle("menu-open", expanded);
  const side = $(".sidebar"),
    shell = $(".shell"),
    toggle = $(".collapse-toggle"),
    trigger = $(".mobile-menu");
  if (side) {
    side.inert = small && mobileNav === "hidden";
    if (expanded) {
      side.setAttribute("role", "dialog");
      side.setAttribute("aria-modal", "true");
    } else {
      side.removeAttribute("role");
      side.removeAttribute("aria-modal");
    }
  }
  if (shell) shell.inert = expanded;
  if (toggle) {
    toggle.replaceChildren(
      icon(collapsed ? "doubleRight" : "doubleLeft"),
      el("span", { class: "collapse-text" }, "Collapse"),
    );
    toggle.setAttribute(
      "aria-label",
      collapsed ? "Expand navigation" : "Collapse navigation",
    );
    toggle.setAttribute("aria-expanded", String(!collapsed));
  }
  trigger?.setAttribute(
    "aria-expanded",
    String(small && mobileNav !== "hidden"),
  );
}
function setDrawer(state) {
  mobileNav =
    typeof state === "boolean" ? (state ? "expanded" : "hidden") : state;
  if (mobileNav === "expanded") menuReturn = document.activeElement;
  syncNavigation();
  if (mobileNav === "expanded") $(".drawer-close")?.focus();
  else if (mobileNav === "hidden") {
    $(".mobile-menu")?.focus();
    menuReturn = null;
  } else if (menuReturn?.isConnected) {
    menuReturn.focus();
    menuReturn = null;
  }
}
function shell() {
  const tooltip = el("div", {
    class: "nav-tooltip",
    role: "tooltip",
    id: "nav-tooltip",
    hidden: true,
  });
  let tooltipFor = null;
  const hide = () => {
    tooltip.hidden = true;
    tooltipFor = null;
  };
  const show = (link, label) => {
    if (!document.body.classList.contains("sidebar-collapsed")) return;
    tooltipFor = link;
    tooltip.textContent = label;
    const rect = link.getBoundingClientRect();
    tooltip.style.top = Math.min(rect.top, innerHeight - 48) + "px";
    tooltip.style.left = rect.right + 12 + "px";
    tooltip.hidden = false;
  };
  const bindTip = (link, label) => {
    let revealTouch = false,
      timer;
    link.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "touch")
        show(link, typeof label === "function" ? label() : label);
    });
    link.addEventListener("pointerleave", (e) => {
      clearTimeout(timer);
      if (e.pointerType !== "touch") hide();
    });
    link.addEventListener("focus", () =>
      show(link, typeof label === "function" ? label() : label),
    );
    link.addEventListener("blur", hide);
    link.addEventListener("pointerdown", (e) => {
      if (
        e.pointerType === "touch" &&
        document.body.classList.contains("sidebar-collapsed")
      ) {
        revealTouch = tooltipFor !== link;
        show(link, typeof label === "function" ? label() : label);
        timer = setTimeout(() => {
          revealTouch = true;
          show(link, typeof label === "function" ? label() : label);
        }, 450);
      }
    });
    link.addEventListener("pointerup", () => clearTimeout(timer));
    link.addEventListener("pointercancel", () => {
      clearTimeout(timer);
      revealTouch = false;
    });
    link.addEventListener(
      "click",
      (e) => {
        if (revealTouch) {
          e.preventDefault();
          e.stopImmediatePropagation();
          revealTouch = false;
          return;
        }
        hide();
      },
      true,
    );
  };
  const collapse = button(
    "",
    () => {
      hide();
      if (mobile()) setDrawer(mobileNav === "rail" ? "expanded" : "rail");
      else {
        localStorage.setItem(
          "mcp-sidebar",
          document.body.classList.contains("sidebar-collapsed")
            ? "expanded"
            : "collapsed",
        );
        syncNavigation();
      }
    },
    "collapse-toggle",
  );
  // Buttons act immediately on touch; long press titles are needed for navigation links.
  collapse.addEventListener("pointerenter", (e) => {
    if (e.pointerType !== "touch") show(collapse, "Expand");
  });
  collapse.addEventListener("pointerleave", hide);
  collapse.addEventListener("focus", () => show(collapse, "Expand"));
  collapse.addEventListener("blur", hide);
  const sidebar = el(
    "aside",
    { class: "sidebar", "aria-label": "Sidebar navigation" },
    el(
      "div",
      { class: "brand" },
      el("span", { class: "brand-icon" }, icon("link")),
      el("span", { class: "brand-text" }, bootstrap.title || "MCP Manager"),
    ),
    el(
      "div",
      { class: "sidebar-controls" },
      button("Close navigation", () => setDrawer("hidden"), "drawer-close"),
      collapse,
    ),
    el("div", { class: "nav-label" }, "Workspace"),
  );
  const navigation = el("nav", {
    "aria-label": "Main navigation",
    class: "sidebar-nav",
  });
  for (const [key, label, i] of nav.filter((x) => !x[3] || admin())) {
    const link = el(
      "a",
      {
        href: "#/" + key,
        class: "nav-link " + (route().name === key ? "active" : ""),
        "aria-label": label,
        "aria-current": route().name === key ? "page" : null,
        "aria-describedby": "nav-tooltip",
      },
      icon(i),
      el("span", { class: "nav-text" }, label),
    );
    bindTip(link, label);
    link.addEventListener("click", () => {
      hide();
      if (mobile() && mobileNav === "expanded") setDrawer("rail");
    });
    navigation.append(link);
  }
  sidebar.append(
    navigation,
    el(
      "div",
      { class: "sidebar-foot" },
      el("div", {}, "Unified access · Run on demand"),
      el("div", {}, admin() ? "Admin workspace" : "Personal workspace"),
    ),
  );
  const main = el("main", { id: "main", tabindex: "-1" }),
    menu = button(
      "",
      () => setDrawer(mobileNav === "hidden" ? "rail" : "hidden"),
      "mobile-menu",
    );
  menu.append(icon("menu"));
  menu.setAttribute("aria-label", "Open navigation");
  const backdrop = button(
    "Close navigation",
    () => setDrawer("hidden"),
    "drawer-backdrop",
  );
  backdrop.tabIndex = -1;
  const actions = topActions({
    me,
    isAdmin: admin(),
    translationConfig,
    onRefresh: refresh,
    onLogout: async () => {
      await api("/auth/logout", { method: "POST" });
      me = null;
      await start();
    },
  });
  $("#app").replaceChildren(
    sidebar,
    backdrop,
    tooltip,
    el(
      "div",
      { class: "shell" },
      el(
        "header",
        { class: "topbar" },
        el(
          "div",
          { class: "actions" },
          menu,
          el(
            "span",
            { class: "muted" },
            "Workspace / " +
              (nav.find((x) => x[0] === route().name)?.[1] || "Dashboard"),
          ),
        ),
        actions,
      ),
      main,
    ),
  );
  syncNavigation();
  return main;
}
async function activateSessionPlugins() {
  if (translationConfig.enabled) {
    const applied = await applyTranslation(
      translationConfig,
      preferredTranslationTarget(translationConfig),
    );
    applied.warnings.forEach((message) => toast(message, "warning"));
  }
}
async function openSession() {
  translationConfig = normalizeTranslationConfig(
    await api("/translation/settings"),
  );
  await render();
  run(activateSessionPlugins);
}
async function auth(register = false) {
  resetTableSelection();
  selectionPage = null;
  const username = field("Username"),
    password = field("Password", "", "password");
  username.input.required = true;
  username.input.autocomplete = "username";
  password.input.required = true;
  password.input.autocomplete = register ? "new-password" : "current-password";
  if (register) password.input.minLength = 10;
  const email = field("Email (optional)", "", "email");
  const err = el("div", { class: "error", hidden: true, role: "alert" }),
    submit = el(
      "button",
      { type: "submit", class: "primary" },
      register ? "Create account" : "Log in",
    );
  const form = el(
    "form",
    { class: "stack" },
    username.node,
    password.node,
    register ? email.node : null,
    err,
    submit,
  );
  form.onsubmit = async (e) => {
    e.preventDefault();
    submit.disabled = true;
    err.hidden = true;
    try {
      await api("/auth/" + (register ? "register" : "login"), {
        method: "POST",
        body: {
          username: username.input.value,
          password: password.input.value,
          ...(register ? { email: email.input.value || "" } : {}),
        },
      });
      if (register) {
        toast("Account created; please log in");
        auth(false);
      } else {
        me = await api("/me");
        history.replaceState(null, "", "#/dashboard");
        await openSession();
      }
    } catch (x) {
      err.textContent = x.message;
      err.hidden = false;
    } finally {
      submit.disabled = false;
    }
  };
  $("#app").replaceChildren(
    el(
      "div",
      { class: "auth" },
      el(
        "section",
        { class: "card" },
        el(
          "div",
          { class: "brand" },
          el("span", { class: "brand-icon" }, icon("link")),
          bootstrap.title || "MCP Manager",
        ),
        el(
          "h1",
          {},
          register
            ? !bootstrap.initialized
              ? "Initialise admin"
              : "Create account"
            : "Welcome back",
        ),
        el(
          "p",
          { class: "muted" },
          register
            ? !bootstrap.initialized
              ? "The first registered account becomes the system administrator."
              : "After you create an account, an administrator assigns your service access."
            : "Log in to manage services, access tokens and call records.",
        ),
        form,
        el(
          "div",
          {
            class: "actions",
            style: "margin-top:20px;justify-content:space-between",
          },
          bootstrap.registration_enabled || !bootstrap.initialized
            ? button(
                register ? "Already have an account? Log in" : "Create account",
                () => auth(!register),
              )
            : null,
          button("Switch theme", theme),
        ),
      ),
    ),
  );
}
async function dashboard(main, signal) {
  main.append(
    title("Dashboard", "Service status and tool calls at a glance.", [
      button("Refresh", refresh),
    ]),
  );
  const d = await api("/dashboard", { signal });
  const stats = [
    ["Total calls", d.calls, "Cumulative calls"],
    ["Running services", d.running_count, d.mcp_count + " services in total"],
    ["Access tokens", d.token_count, "Tool access by permission"],
    ["Active leases", d.lease_count, "Connections: " + d.connection_count],
    [
      "Concurrent calls",
      d.runtime_capacity?.active_business_calls,
      "Queued: " + (d.runtime_capacity?.queued_business_calls ?? 0),
    ],
  ];
  main.append(
    el(
      "div",
      { class: "stats" },
      stats.map(([a, b, c]) =>
        el(
          "div",
          { class: "stat" },
          el("span", { class: "muted" }, a),
          el("strong", {}, b ?? 0),
          el("small", {}, c),
        ),
      ),
    ),
  );
  const points = d.daily || [],
    max = Math.max(1, ...points.map((x) => x.calls));
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 700 190");
  svg.setAttribute("class", "chart");
  svg.setAttribute("role", "img");
  svg.setAttribute(
    "aria-label",
    "Daily call volume: " +
      points.map((x) => x.day + " " + x.calls + " calls").join("; "),
  );
  for (let i = 0; i < points.length; i++) {
    const x = 35 + (i * 630) / Math.max(1, points.length),
      h = (points[i].calls / max) * 145;
    const rect = document.createElementNS(svg.namespaceURI, "rect");
    for (const [k, v] of Object.entries({
      x,
      y: 155 - h,
      width: Math.max(2, 550 / Math.max(1, points.length)),
      height: h,
      rx: 3,
      fill: "#3b82f6",
    }))
      rect.setAttribute(k, v);
    const t = document.createElementNS(svg.namespaceURI, "title");
    t.textContent = points[i].day + ": " + points[i].calls + " calls";
    rect.append(t);
    svg.append(rect);
  }
  main.append(
    el(
      "div",
      { class: "grid2" },
      el(
        "section",
        { class: "card" },
        el("h2", {}, "Call trend"),
        points.length ? svg : empty("No call records yet"),
        el(
          "div",
          { class: "muted" },
          points.length ? points[0].day + " — " + points.at(-1).day : "",
        ),
      ),
      el(
        "section",
        { class: "card" },
        el("h2", {}, "Call results"),
        ...["success", "failed", "unknown", "cancelled"].map((s, i) =>
          el(
            "div",
            { class: "toolbar" },
            badge(["Succeeded", "Failed", "Unknown", "Cancelled"][i]),
            el("strong", {}, d[s] ?? d.by_status?.[s] ?? 0),
          ),
        ),
        el(
          "p",
          { class: "muted", style: "margin-top:15px" },
          "Stopped services: " + (d.stopped_count ?? 0),
        ),
      ),
    ),
  );
  main.append(
    el(
      "section",
      { class: "card", "data-dashboard-recent": "" },
      el("h2", {}, "Recent calls"),
      d.recent?.length
        ? el(
            "div",
            { class: "table-scroll" },
            el(
              "table",
              {},
              el(
                "thead",
                {},
                el(
                  "tr",
                  {},
                  ...["Time", "Service / tool", "Result", "Duration"].map((x) =>
                    el("th", {}, x),
                  ),
                ),
              ),
              el(
                "tbody",
                {},
                d.recent.map((x) =>
                  el(
                    "tr",
                    {},
                    el("td", {}, date(x.timestamp)),
                    el("td", {}, x.mcp_name || x.mcp_id, " / ", x.tool_name),
                    el("td", {}, badge(x.status)),
                    el("td", {}, (x.duration_ms ?? "—") + " ms"),
                  ),
                ),
              ),
            ),
          )
        : empty("Calls will appear here after the first tool call completes."),
    ),
  );
  let busy = false;
  const tick = async () => {
    if (busy || signal.aborted || document.hidden || !main.isConnected) return;
    busy = true;
    try {
      const next = await api("/dashboard", { signal });
      const values = [
        next.calls,
        next.running_count,
        next.token_count,
        next.lease_count,
        next.runtime_capacity?.active_business_calls,
      ];
      main.querySelectorAll(".stat strong").forEach((node, i) => {
        const value = String(values[i] ?? 0);
        if (node.textContent !== value) node.textContent = value;
      });
      const subtitles = main.querySelectorAll(".stat small");
      if (subtitles[1])
        subtitles[1].textContent = (next.mcp_count ?? 0) + " services in total";
      if (subtitles[3])
        subtitles[3].textContent =
          "Connections: " + (next.connection_count ?? 0);
      if (subtitles[4])
        subtitles[4].textContent =
          "Queued: " + (next.runtime_capacity?.queued_business_calls ?? 0);
      const stopped = main.querySelector(".grid2 .card:last-child>p");
      if (stopped)
        stopped.textContent = "Stopped services: " + (next.stopped_count ?? 0);
      const counts = main.querySelectorAll(".grid2 .toolbar strong");
      ["success", "failed", "unknown", "cancelled"].forEach((key, i) => {
        if (counts[i])
          counts[i].textContent = next[key] ?? next.by_status?.[key] ?? 0;
      });
      if (pretty(next.daily) !== pretty(d.daily)) {
        const list = next.daily || [],
          maximum = Math.max(1, ...list.map((x) => x.calls));
        svg.replaceChildren();
        list.forEach((value, i) => {
          const rect = document.createElementNS(svg.namespaceURI, "rect"),
            height = (value.calls / maximum) * 145;
          for (const [k, v] of Object.entries({
            x: 35 + (i * 630) / Math.max(1, list.length),
            y: 155 - height,
            width: Math.max(2, 550 / Math.max(1, list.length)),
            height,
            rx: 3,
            fill: "#3b82f6",
          }))
            rect.setAttribute(k, v);
          const t = document.createElementNS(svg.namespaceURI, "title");
          t.textContent = value.day + ": " + value.calls + " calls";
          rect.append(t);
          svg.append(rect);
        });
        const chartCard = main.querySelector(".grid2 .card");
        if (!svg.isConnected) {
          chartCard.querySelector(".empty")?.remove();
          chartCard.insertBefore(svg, chartCard.children[1]);
        }
        svg.setAttribute(
          "aria-label",
          "Daily call volume: " +
            list.map((x) => x.day + " " + x.calls + " calls").join("; "),
        );
      }
      const chartLabel = main.querySelector(".grid2 .card:first-child>.muted");
      if (chartLabel) {
        const daily = next.daily || [];
        chartLabel.textContent = daily.length
          ? daily[0].day + " — " + daily.at(-1).day
          : "";
      }
      if (pretty(next.recent) !== pretty(d.recent)) {
        const section = main.querySelector("[data-dashboard-recent]"),
          items = next.recent || [];
        section.querySelector(".empty")?.remove();
        let table = section.querySelector("table");
        if (items.length && !table) {
          table = el(
            "table",
            {},
            el(
              "thead",
              {},
              el(
                "tr",
                {},
                ...["Time", "Service / tool", "Result", "Duration"].map((x) =>
                  el("th", {}, x),
                ),
              ),
            ),
            el("tbody"),
          );
          section.append(el("div", { class: "table-scroll" }, table));
        }
        if (table) {
          const tbody = table.querySelector("tbody");
          for (let i = 0; i < items.length; i++) {
            const item = items[i],
              values = [
                date(item.timestamp),
                (item.mcp_name || item.mcp_id || "") + " / " + item.tool_name,
                badge(item.status),
                (item.duration_ms ?? "—") + " ms",
              ];
            let row = tbody.children[i];
            if (!row) {
              row = el(
                "tr",
                {},
                values.map((value) => el("td", {}, value)),
              );
              tbody.append(row);
            } else
              values.forEach((value, index) => {
                const candidate = el("td", {}, value);
                if (!row.children[index].isEqualNode(candidate))
                  row.children[index].replaceChildren(...candidate.childNodes);
              });
          }
          while (tbody.children.length > items.length) tbody.lastChild.remove();
          table.parentElement.hidden = !items.length;
        }
        if (!items.length)
          section.append(
            empty(
              "Calls will appear here after the first tool call completes.",
            ),
          );
      }
      Object.assign(d, next);
    } catch (e) {
      if (e.name !== "AbortError") main.dataset.refreshError = e.message;
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(tick, 10000);
  signal.addEventListener("abort", () => clearInterval(timer), { once: true });
}

async function grants(value = {}) {
  const mode = selectField("Service scope", value.scope_mode || "selected", [
      ["selected", "Selected services only"],
      ["all", "All authorised services (including future ones)"],
    ]),
    selected = new Set(value.mcp_ids || []);
  const search = field("Search authorised services", "", "search"),
    protocol = selectField("Filter by protocol", "", [
      ["", "All protocols"],
      ...["stdio", "streamable-http", "sse", "rest"].map((x) => [x, x]),
    ]),
    list = el("div", { class: "grant-list" }),
    count = el("div", { class: "grant-count muted", "aria-live": "polite" }),
    pager = el("div", { class: "pagination" });
  let items = [],
    page = 1,
    total = 0,
    epoch = 0,
    timer;
  const renderList = () => {
    count.textContent = selected.size + " selected · " + total + " matching";
    list.replaceChildren(
      ...items.map((x) => {
        const c = check(x.name + " · " + x.transport, selected.has(x.id));
        c.input.addEventListener("change", () => {
          c.input.checked ? selected.add(x.id) : selected.delete(x.id);
          renderList();
        });
        return c.node;
      }),
    );
    if (!items.length)
      list.append(el("span", { class: "muted" }, "No matching services."));
    pager.replaceChildren();
    const previous = button("Previous", () => {
        page--;
        load();
      }),
      next = button("Next", () => {
        page++;
        load();
      });
    previous.disabled = page <= 1;
    next.disabled = page * 50 >= total;
    pager.append(
      el(
        "span",
        { class: "total" },
        "Page " + page + " / " + Math.max(1, Math.ceil(total / 50)),
      ),
      previous,
      next,
    );
  };
  const load = async () => {
    const request = ++epoch,
      listQuery = new URLSearchParams({
        page: String(page),
        page_size: "50",
        q: search.input.value.trim(),
      });
    if (protocol.input.value) listQuery.set("transport", protocol.input.value);
    list.replaceChildren(loading("Loading service summaries…"));
    const result = await api("/mcps?" + listQuery);
    if (request !== epoch) return;
    items = result.items || [];
    total = result.total || 0;
    renderList();
  };
  const choosePage = () => {
    mode.input.value = "selected";
    items.forEach((x) => selected.add(x.id));
    toggle();
    renderList();
  };
  const controls = el(
    "div",
    { class: "stack" },
    el("div", { class: "form-grid" }, search.node, protocol.node),
    count,
    el(
      "div",
      { class: "actions" },
      button("Select this page", choosePage),
      button("Clear selection", () => {
        selected.clear();
        mode.input.value = "selected";
        toggle();
        renderList();
      }),
    ),
    list,
    pager,
  );
  const toggle = () => (controls.hidden = mode.input.value === "all");
  mode.input.onchange = toggle;
  search.input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      page = 1;
      load();
    }, 250);
  };
  protocol.input.onchange = () => {
    page = 1;
    load();
  };
  toggle();
  await load();
  return {
    node: el("div", { class: "stack grant-selector" }, mode.node, controls),
    value: () => ({ scope_mode: mode.input.value, mcp_ids: [...selected] }),
  };
}
async function copyToken(row) {
  let data;
  try {
    data = await api("/tokens/" + row.id + "/secret");
  } catch (e) {
    if (e.code === "token_secret_unavailable") {
      await tokenEditor({ ...row, secret_available: false });
      return;
    }
    throw e;
  }
  try {
    await navigator.clipboard.writeText(data.token);
    toast("Token copied");
  } catch {
    secret(data.token);
  }
}
async function tokenEditor(row) {
  const name = field("Token name", row?.name || "");
  name.input.required = true;
  const scope = await grants(row),
    discovery = selectField(
      "Tool discovery mode",
      row?.discovery_mode || "discovery",
      [
        ["discovery", "Discover tools on demand"],
        ["native", "Native tool catalogue"],
      ],
    );
  const help = el("p", { class: "notice" });
  const describe = () =>
    (help.textContent =
      discovery.input.value === "discovery"
        ? "Discover MCP services first, then fetch the full tool parameter definitions, and finally call by exact name. The hybrid search settings in system settings apply to on-demand discovery."
        : "The client fetches all tool definitions within the current token's authorised scope directly.");
  discovery.input.onchange = describe;
  describe();
  const expiry = field(
    "Expiry time (optional)",
    row?.expires_at
      ? new Date(
          new Date(row.expires_at).getTime() -
            new Date().getTimezoneOffset() * 60000,
        )
          .toISOString()
          .slice(0, 16)
      : "",
    "datetime-local",
  );
  const resourceTools = check(
      "Enable resource tools",
      row?.enable_resource_tools,
    ),
    proposalTools = check(
      "Allow agents to submit/query MCP proposals",
      row?.enable_mcp_proposal,
    ),
    resourceHelp = el(
      "div",
      { class: "stack" },
      resourceTools.node,
      el(
        "p",
        { class: "muted" },
        "When enabled, resources, prompts and templates can be discovered and read on demand via gateway_search_resources / gateway_read_resource. This option is independent of the system's native resource list switch.",
      ),
    ),
    proposalHelp = el(
      "div",
      { class: "stack" },
      proposalTools.node,
      el(
        "p",
        { class: "muted" },
        "Admin tokens only. Adds gateway_mcp_proposals so agents can submit MCP configurations singly or in bulk to the approval queue and query proposal review status; services are not created directly.",
      ),
    ),
    disabled = check("Disable token", row?.disabled),
    parts = [
      name.node,
      scope.node,
      discovery.node,
      help,
      resourceHelp,
      ...(admin() ? [proposalHelp] : []),
      expiry.node,
    ];
  if (row) {
    parts.push(disabled.node);
    let data;
    if (row.secret_available) {
      try {
        data = await api("/tokens/" + row.id + "/secret");
      } catch (e) {
        if (e.code !== "token_secret_unavailable") throw e;
      }
    }
    if (data) {
      const value = field("Access token value", data.token);
      value.input.readOnly = true;
      value.input.setAttribute("aria-label", "Access token value");
      value.input.autocomplete = "off";
      parts.push(
        value.node,
        button("Copy token", () => copyToken(row)),
      );
    } else
      parts.push(
        el(
          "p",
          { class: "notice" },
          "The original value of this token was not saved or cannot be decrypted right now, but you can still edit its settings. Rotate it once to display and copy the new value.",
        ),
      );
  }
  formDialog(
    row ? "Edit access token" : "Create access token",
    parts,
    async () => {
      const result = await api("/tokens" + (row ? "/" + row.id : ""), {
        method: row ? "PATCH" : "POST",
        body: {
          name: name.input.value,
          ...scope.value(),
          discovery_mode: discovery.input.value,
          enable_resource_tools: resourceTools.input.checked,
          ...(admin()
            ? { enable_mcp_proposal: proposalTools.input.checked }
            : {}),
          expires_at: expiry.input.value
            ? new Date(expiry.input.value).toISOString()
            : null,
          ...(row ? { disabled: disabled.input.checked } : {}),
        },
      });
      await refresh();
      if (result.token) secret(result.token);
    },
  );
}
function secret(value) {
  const box = el("code", { class: "secret" }, value);
  dialog(
    "Access token",
    el(
      "div",
      { class: "stack" },
      el(
        "p",
        { class: "notice" },
        "You can copy it again from the access token list, or open the editor to view the full value.",
      ),
      box,
      button("Copy token", async () => {
        await navigator.clipboard.writeText(value);
        toast("Copied");
      }),
    ),
  );
}
async function tokens(main, signal) {
  main.append(
    title(
      "Access tokens",
      "Create separate credentials and service scopes for different clients.",
      [button("Create token", () => tokenEditor(), "primary")],
    ),
  );
  if (admin()) {
    const params = route().params,
      view = selectField("Token view", params.get("view") || "mine", [
        ["mine", "My tokens"],
        ["all", "All users' tokens"],
      ]);
    const username = field("Filter by username", params.get("username") || "");
    username.input.setAttribute("aria-label", "Filter by username");
    username.input.disabled = view.input.value !== "all";
    const filters = el(
      "form",
      { class: "toolbar" },
      view.node,
      username.node,
      el(
        "label",
        { class: "filter-submit-field" },
        el("span", { class: "field-label" }, " "),
        el("button", { type: "submit" }, "Filter users"),
      ),
    );
    const apply = () => {
      const p = new URLSearchParams(params);
      p.set("view", view.input.value);
      p.set("page", "1");
      if (view.input.value === "all" && username.input.value.trim())
        p.set("username", username.input.value.trim());
      else p.delete("username");
      if (view.input.value === "mine") p.delete("user_id");
      navigate("tokens", p);
    };
    view.input.onchange = apply;
    filters.onsubmit = (e) => {
      e.preventDefault();
      apply();
    };
    main.append(filters);
  }
  await tablePage(main, {
    path: "/tokens",
    signal,
    columns: [
      [
        "Name",
        (x) =>
          el(
            "div",
            {},
            x.name,
            el("span", { class: "subtext code" }, x.prefix + "…"),
          ),
      ],
      ...(admin() ? [["Owner", (x) => x.username || x.user_id]] : []),
      [
        "Tool catalogue",
        (x) =>
          el(
            "div",
            {},
            badge(x.discovery_mode),
            el(
              "span",
              { class: "subtext" },
              "Gateway tools: " +
                (3 +
                  (x.enable_resource_tools ? 2 : 0) +
                  (x.enable_mcp_proposal ? 1 : 0)),
            ),
          ),
      ],
      [
        "Scope",
        (x) =>
          x.scope_mode === "all"
            ? "All authorised services"
            : (x.mcp_ids?.length || 0) + " services",
      ],
      ["Status", (x) => badge(x.disabled ? "disabled" : "active")],
      [
        "Calls",
        (x) =>
          el(
            "div",
            {},
            x.call_count ?? "—",
            el(
              "span",
              { class: "subtext" },
              "Succeeded " +
                (x.success_count ?? "—") +
                " / failed " +
                (x.failed_count ?? "—"),
            ),
          ),
      ],
      ["Expires", (x) => date(x.expires_at)],
    ],
    filters: [
      [
        "disabled",
        "Status",
        [
          ["false", "Enabled"],
          ["true", "Disabled"],
        ],
      ],
    ],
    rowActions: (r) => [
      ...(r.secret_available ? [button("Copy", () => copyToken(r))] : []),
      button("Stats", async () =>
        detail(
          "Token call statistics",
          await api("/tokens/" + r.id + "/stats"),
        ),
      ),
      button("Edit", () => tokenEditor(r)),
      button("Rotate", () =>
        ask(
          "The old token is invalidated immediately after rotation.",
          async () => {
            const d = await api("/tokens/" + r.id + "/rotate", {
              method: "POST",
            });
            secret(d.token);
            refresh();
          },
        ),
      ),
      button(
        "Delete",
        () =>
          ask('Delete token "' + r.name + '"?', async () => {
            await api("/tokens/" + r.id, { method: "DELETE" });
            refresh();
          }),
        "danger",
      ),
    ],
    bulk: [
      ...["enable", "disable", "delete"].map((a, i) => [
        ["Enable selected", "Disable selected", "Delete selected"][i],
        (ids) =>
          ask("Apply this action to " + ids.length + " tokens?", async () => {
            const results = [];
            for (const id of ids) {
              try {
                await api("/tokens/" + id, {
                  method: a === "delete" ? "DELETE" : "PATCH",
                  ...(a === "delete"
                    ? {}
                    : { body: { disabled: a === "disable" } }),
                });
                results.push({ id, ok: true });
              } catch (e) {
                results.push({ id, ok: false, error: e.message });
              }
            }
            detail("Batch results", results);
            return results.every((item) => item.ok);
          }),
      ]),
    ],
  });
}
async function users(main, signal) {
  main.append(
    title("Users", "Manage accounts, roles and MCP service authorisation.", [
      button("Create user", () => userEditor(), "primary"),
    ]),
  );
  await tablePage(main, {
    path: "/users",
    signal,
    columns: [
      [
        "User",
        (x) =>
          el(
            "div",
            {},
            x.username,
            el("span", { class: "subtext" }, x.email || "No email set"),
          ),
      ],
      ["Role", (x) => badge(x.role)],
      [
        "Service scope",
        (x) =>
          x.scope_mode === "all"
            ? "All services"
            : (x.mcp_ids?.length || 0) + " services",
      ],
      ["Status", (x) => badge(x.disabled ? "disabled" : "active")],
      ["Created", (x) => date(x.created_at)],
    ],
    filters: [
      [
        "role",
        "Role",
        [
          ["admin", "Admin"],
          ["user", "User"],
        ],
      ],
      [
        "disabled",
        "Status",
        [
          ["false", "Active"],
          ["true", "Disabled"],
        ],
      ],
    ],
    rowActions: (r) => [
      button("Edit", () => userEditor(r)),
      button(
        "Delete",
        () =>
          ask(
            'Delete user "' + r.username + '" and their access?',
            async () => {
              await api("/users/" + r.id, { method: "DELETE" });
              refresh();
            },
          ),
        "danger",
      ),
    ],
    bulk: [
      ...["enable", "disable", "delete"].map((a, i) => [
        ["Enable selected", "Disable selected", "Delete selected"][i],
        (ids) =>
          ask(
            ["Enable", "Disable", "Delete"][i] + " " + ids.length + " users?",
            () => batchResults("/users/batch", ids, { action: a }),
          ),
      ]),
    ],
  });
}
async function userEditor(row) {
  const username = field("Username", row?.username || ""),
    email = field("Email", row?.email || "", "email"),
    password = field(
      row ? "New password (leave blank to keep)" : "Password",
      "",
      "password",
    ),
    role = selectField("Role", row?.role || "user", [
      ["user", "User"],
      ["admin", "Admin"],
    ]),
    disabled = check("Disable account", row?.disabled),
    scope = await grants(row);
  username.input.required = true;
  password.input.required = !row;
  password.input.minLength = 10;
  formDialog(
    row ? "Edit user" : "Create user",
    [
      el(
        "div",
        { class: "form-grid" },
        username.node,
        email.node,
        password.node,
        role.node,
      ),
      scope.node,
      disabled.node,
    ],
    async () => {
      await api("/users" + (row ? "/" + row.id : ""), {
        method: row ? "PATCH" : "POST",
        body: {
          username: username.input.value,
          email: email.input.value || "",
          role: role.input.value,
          disabled: disabled.input.checked,
          ...scope.value(),
          ...(password.input.value ? { password: password.input.value } : {}),
        },
      });
      refresh();
    },
  );
}
function serviceCapabilities(row) {
  const summary = row.personal_credentials;
  if (!summary)
    return (
      capabilitySummary(row) ||
      el("span", { class: "muted" }, "No capability cache yet")
    );
  return el(
    "div",
    { class: "service-capabilities" },
    el(
      "span",
      { class: "subtext" },
      summary.current_user_configured
        ? "Current user's capabilities"
        : "Current user not authenticated",
    ),
    summary.current_user_configured || row.cache_stale
      ? capabilitySummary(row, {
          includeUnavailable: summary.current_user_configured,
        })
      : null,
    el(
      "span",
      {
        class: "subtext",
        title:
          "Counts enabled users (including admins) with access to this service; credentials must be fully saved, and OAuth also needs valid authorisation.",
      },
      "Authenticated " + summary.configured_users + " / " + summary.total_users,
    ),
  );
}
async function mcps(main, signal) {
  main.append(
    title(
      "MCP services",
      "Configure services centrally, start them on demand and share the full MCP capabilities.",
      [
        button("Import config", () => mcpImport(refresh)),
        button("Export config", () =>
          ask(
            "Export all MCP service configurations as a JSON file? Sensitive fields are redacted and must be filled in again after re-importing.",
            async () =>
              download(
                "mcp-services.json",
                await api("/mcps/export", {
                  method: "POST",
                  body: { include_secrets: false },
                }),
              ),
          ),
        ),
        button("Add service", () => mcpEditor(null, refresh), "primary"),
      ],
    ),
  );
  await tablePage(main, {
    path: "/mcps",
    signal,
    columns: [
      [
        "Service name",
        (x) =>
          el(
            "div",
            {},
            el("strong", {}, x.name),
            el("span", { class: "subtext" }, x.description || x.slug),
            x.startup_failure_count > 0
              ? el(
                  "span",
                  {
                    class: x.status === "failed" ? "subtext danger" : "subtext",
                  },
                  "Failed " +
                    x.startup_failure_count +
                    " times in a row · " +
                    (x.last_startup_error || "Unknown reason"),
                )
              : null,
          ),
      ],
      ["Transport", (x) => badge(x.transport)],
      ["Run policy", (x) => badge(x.mode)],
      ["Run status", (x) => badge(x.status || "stopped")],
      ["Capabilities", serviceCapabilities],
      ["Cache status / time", (x) => cacheInfo(x)],
    ],
    filters: [
      [
        "transport",
        "Transport",
        [
          ["stdio", "stdio"],
          ["streamable-http", "Streamable HTTP"],
          ["sse", "SSE"],
          ["rest", "REST"],
        ],
      ],
      [
        "mode",
        "Policy",
        [
          ["lazy", "On demand"],
          ["eager", "Always on"],
          ["disabled", "Disabled"],
        ],
      ],
      [
        "status",
        "Status",
        [
          ["running", "Running"],
          ["ready", "Ready"],
          ["stopped", "Stopped"],
          ["failed", "Repeatedly failing"],
        ],
      ],
    ],
    rowActions: (r) => [
      button("Capabilities/test", () => mcpTools(r, admin())),
      button("Edit", () => mcpEditor(r, refresh)),
      button("More", () => mcpMore(r)),
    ],
    bulk: [
      ...[
        "start",
        "stop",
        "refresh",
        "lazy",
        "enable",
        "disable",
        "delete",
      ].map((a, i) => [
        [
          "Start",
          "Stop",
          "Refresh cache",
          "Set on demand",
          "Set always on",
          "Set disabled",
          "Delete",
        ][i],
        (ids) =>
          ask("Apply this action to " + ids.length + " services?", async () => {
            const success = await batchJobs(
              "/mcps/batch",
              ids,
              { action: a },
              {
                autoCloseOnSuccess: a === "delete",
                title: a === "delete" ? "Deleting services" : "Background job",
              },
            );
            if (success && a === "delete")
              toast("Deletion complete", "success");
            return success;
          }),
      ]),
      [
        "Export",
        async (ids) =>
          download(
            "mcp-services.json",
            await api("/mcps/export", {
              method: "POST",
              body: { ids, include_secrets: false },
            }),
          ),
        { reload: false },
      ],
    ],
  });
}
function mcpMore(r) {
  const d = dialog(
    r.name + " · Service actions",
    el(
      "div",
      { class: "stack" },
      ...["start", "stop", "refresh", "copy"].map((a, i) =>
        button(
          [
            "Start service",
            "Stop service",
            "Refresh capability cache",
            "Copy service",
          ][i],
          async () => {
            try {
              const data = await api("/mcps/" + r.id + "/" + a, {
                method: "POST",
              });
              detail("Result", data);
            } finally {
              refresh();
            }
          },
        ),
      ),
      r.auth_type === "oauth"
        ? button("OAuth authorisation", () => oauthDialog(r, admin(), refresh))
        : null,
      button(
        "Delete service",
        () =>
          ask('Delete service "' + r.name + '"?', async () => {
            await api("/mcps/" + r.id, { method: "DELETE" });
            d.close();
            refresh();
          }),
        "danger",
      ),
    ),
  );
}

async function rejectProposal(row) {
  const reason = field("Rejection reason", "", "textarea");
  reason.input.required = true;
  formDialog(
    "Reject MCP proposal",
    [reason.node],
    async () => {
      await api("/mcp-proposals/" + row.id + "/reject", {
        method: "POST",
        body: { reason: reason.input.value },
      });
      refresh();
    },
    { saveLabel: "Confirm rejection" },
  );
}
function proposalTestResult(row) {
  const result = row.test_result || {},
    tested = row.tested_at
      ? el("span", { class: "subtext" }, "Last tested: " + date(row.tested_at))
      : null;
  if (row.test_status === "success") {
    const errors = new Map(
        (result.capability_errors || []).map((x) => [x.capability, x.error]),
      ),
      part = (key, label, count) =>
        errors.has(key)
          ? label + " unavailable (" + errors.get(key) + ")"
          : label + " " + (count ?? 0);
    return el(
      "div",
      {},
      errors.size ? "Partially available" : "Succeeded",
      el(
        "span",
        { class: "subtext" },
        [
          ["tools", "Tools", result.tool_count],
          ["resources", "Resources", result.resource_count],
          ["prompts", "Prompts", result.prompt_count],
          ["templates", "Templates", result.template_count],
        ]
          .map((x) => part(...x))
          .join(" · "),
      ),
      tested,
    );
  }
  if (row.test_status === "failed")
    return el(
      "div",
      {},
      el("span", { class: "danger" }, "Test failed"),
      el(
        "span",
        { class: "subtext danger" },
        row.test_error || "Unknown reason",
      ),
      tested,
    );
  if (row.test_status === "cancelled")
    return el("div", {}, "Cancelled", tested);
  return el("div", {}, "Awaiting test (pending)", tested);
}
function proposalTestButton(row) {
  const resource = "/mcp-proposals/" + row.id + "/test-capabilities";
  const showCached = () =>
    capabilityBrowser({ resource, title: row.name + " · Test capabilities" });
  const test = async () => {
    toast("Testing MCP connection…", "info");
    try {
      const result = await api(
        "/mcp-proposals/" + row.id + "/test?summary=true",
        { method: "POST" },
      );
      toast(
        "Test succeeded: found " + (result.tool_count || 0) + " tools",
        "success",
      );
      showCached();
    } catch (e) {
      toast("Test failed: " + e.message, "fail");
    } finally {
      refresh();
    }
  };
  return button("Test capabilities", async () => {
    if (row.auth_type === "oauth") {
      toast(
        "OAuth proposals can only be verified after approval and authorisation",
        "warning",
      );
      return;
    }
    if (row.test_status === "success") {
      const choice = dialog(
        "Existing capability catalogue",
        el(
          "div",
          { class: "stack" },
          el(
            "p",
            { class: "notice" },
            "A cached capability catalogue was found. View it directly, or reconnect to the service to refresh it.",
          ),
          el(
            "div",
            { class: "actions" },
            button("View cached catalogue", () => {
              choice.close();
              showCached();
            }),
            button(
              "Refresh catalogue",
              async () => {
                choice.close();
                await test();
              },
              "primary",
            ),
          ),
        ),
      );
      return;
    }
    await test();
  });
}

async function proposals(main, signal) {
  main.append(
    title(
      "MCP approvals",
      "Review standard MCP configurations submitted by agents, set policies and test them before adding to the service list.",
    ),
  );
  await tablePage(main, {
    path: "/mcp-proposals",
    signal,
    columns: [
      [
        "MCP",
        (x) =>
          el(
            "div",
            {},
            el("strong", {}, x.name),
            el(
              "span",
              { class: "subtext" },
              x.purpose || "No purpose declared",
            ),
          ),
      ],
      [
        "Source",
        (x) =>
          el(
            "div",
            {},
            x.source || "agent",
            el("span", { class: "subtext code" }, x.token_id),
          ),
      ],
      ["Protocol", (x) => badge(x.transport)],
      [
        "Declared capabilities",
        (x) => (x.declared_capabilities || []).join(", ") || "—",
      ],
      [
        "Requested permissions",
        (x) => (x.requested_permissions || []).join(", ") || "—",
      ],
      ["Status", (x) => badge(x.status)],
      ["Test result", proposalTestResult],
      [
        "Policy / isolation",
        (x) =>
          (x.mode || "To be configured") +
          " / " +
          (x.isolation || "To be configured"),
      ],
      ["Submitted", (x) => date(x.created_at)],
    ],
    filters: [
      [
        "status",
        "Status",
        [
          ["pending", "Pending approval"],
          ["incomplete", "Configuration incomplete"],
          ["approved", "Approved"],
          ["rejected", "Rejected"],
        ],
      ],
    ],
    rowActions: (r) => [
      button("Details", async () =>
        detail("Proposal details", await api("/mcp-proposals/" + r.id)),
      ),
      ...(!["approved", "rejected"].includes(r.status) &&
      r.test_status === "success"
        ? [
            button("Capability catalogue", () =>
              capabilityBrowser({
                resource: "/mcp-proposals/" + r.id + "/test-capabilities",
                title: r.name + " · Test capabilities",
              }),
            ),
          ]
        : []),
      ...(!["approved", "rejected"].includes(r.status)
        ? [
            button("Configure", () => proposalEditor(r, refresh)),
            proposalTestButton(r),
            button(
              "Approve",
              () =>
                ask(
                  "Approve and add to the MCP service list?" +
                    (r.mode && r.isolation
                      ? ""
                      : " (No start policy/instance isolation is configured, so the defaults will be used: on demand / service-shared. You can also configure them later in the MCP service list.)"),
                  async () => {
                    await api("/mcp-proposals/" + r.id + "/approve", {
                      method: "POST",
                      body: {},
                    });
                    refresh();
                  },
                ),
              "primary",
            ),
            button("Reject", () => rejectProposal(r), "danger"),
          ]
        : []),
      button(
        "Delete",
        () =>
          ask('Delete "' + r.name + '" from the approval list?', async () => {
            await api("/mcp-proposals/" + r.id, { method: "DELETE" });
            refresh();
          }),
        "danger",
      ),
    ],
    bulk: [
      [
        "Configure selected",
        (ids) => {
          const mode = selectField("Start policy", "lazy", [
              ["lazy", "On demand"],
              ["eager", "Always on"],
              ["disabled", "Disabled"],
            ]),
            isolation = selectField("Instance isolation", "service", [
              ["service", "Service-shared"],
              ["user", "Per-user"],
              ["session", "Per-session"],
            ]),
            ci = selectField("OAuth configuration isolation", "", [
              ["", "Not set"],
              ["shared", "Shared configuration"],
              ["user", "Per-user configuration"],
            ]);
          return formAction(
            "Configure selected",
            [mode.node, isolation.node, ci.node],
            () =>
              batchResults("/mcp-proposals/batch", ids, {
                action: "configure",
                configuration: {
                  mode: mode.input.value,
                  isolation: isolation.input.value,
                  config_isolation: ci.input.value || null,
                },
              }),
          );
        },
      ],
      [
        "Test selected",
        (ids) =>
          batchJobs(
            "/mcp-proposals/batch-test",
            ids,
            {},
            {
              title: "MCP batch test",
              stopLabel: "Stop testing",
              completeLabel: "Close",
            },
          ),
      ],
      [
        "Approve selected",
        (ids) =>
          ask(
            "Approve " +
              ids.length +
              " proposals and add the services? (Those without a start policy/instance isolation will use the defaults: on demand / service-shared. You can also configure them later in the MCP service list.)",
            () =>
              batchResults("/mcp-proposals/batch", ids, { action: "approve" }),
          ),
      ],
      [
        "Reject selected",
        (ids) => {
          const reason = field("Common rejection reason", "", "textarea");
          reason.input.required = true;
          return formAction("Reject selected", [reason.node], () =>
            batchResults("/mcp-proposals/batch", ids, {
              action: "reject",
              reason: reason.input.value,
            }),
          );
        },
      ],
      [
        "Delete selected",
        (ids) =>
          ask("Delete " + ids.length + " approval records?", () =>
            batchResults("/mcp-proposals/batch", ids, { action: "delete" }),
          ),
      ],
    ],
  });
}

async function logs(main, signal) {
  main.append(
    title(
      "Call logs",
      "Trace request sources, tool parameters, results and durations.",
      admin()
        ? [
            button("Rebuild log index", () =>
              ask("Rebuild the index from the raw logs?", async () =>
                jobDialog(await api("/logs/rebuild", { method: "POST" })),
              ),
            ),
          ]
        : [],
    ),
  );
  const p = route().params;
  const advanced = el("form", { class: "card form-grid" }),
    entries = [
      ...(admin()
        ? [
            ["username", "Username"],
            ["user_id", "User ID"],
          ]
        : []),
      ["token_id", "Token ID"],
      ["mcp_id", "Service ID"],
      ["tool_name", "Tool name"],
      ["from_time", "Start time"],
      ["to_time", "End time"],
      ["source", "Source"],
    ].map(([k, l]) => {
      const f = field(
        l,
        p.get(k) || "",
        k.endsWith("_time") ? "datetime-local" : "text",
      );
      advanced.append(f.node);
      return [k, f.input];
    });
  advanced.append(el("button", { type: "submit" }, "Apply filters"));
  advanced.onsubmit = (e) => {
    e.preventDefault();
    const q = new URLSearchParams(p);
    for (const [k, f] of entries) {
      if (f.value)
        q.set(
          k,
          k.endsWith("_time") ? new Date(f.value).toISOString() : f.value,
        );
      else q.delete(k);
    }
    q.set("page", "1");
    navigate("logs", q);
  };
  const disclosure = el(
    "details",
    {},
    el("summary", {}, "Advanced filters"),
    advanced,
  );
  main.append(disclosure);
  await tablePage(main, {
    path: "/logs",
    signal,
    columns: [
      ["Time", (x) => date(x.timestamp)],
      [
        "User / token",
        (x) =>
          el(
            "div",
            {},
            x.username || "Anonymous",
            el("span", { class: "subtext" }, x.token_name || "—"),
          ),
      ],
      [
        "Service / tool",
        (x) =>
          el(
            "div",
            {},
            x.mcp_name || x.mcp_id,
            el("span", { class: "subtext code" }, x.tool_name),
          ),
      ],
      ["Result", (x) => badge(x.status)],
      ["Duration", (x) => (x.duration_ms ?? "—") + " ms"],
      ["Source", "source"],
    ],
    filters: [
      [
        "status",
        "Result",
        [
          ["success", "Succeeded"],
          ["tool_error", "Tool error"],
          ["gateway_error", "Gateway error"],
          ["outcome_unknown", "Unknown"],
          ["cancelled", "Cancelled"],
        ],
      ],
    ],
    actions: [
      button("Export filtered results", () =>
        directDownload("/logs/export?" + p, "mcp-logs.json"),
      ),
      ...(admin()
        ? [
            button(
              "Delete all matching",
              () =>
                ask("Permanently delete all matching logs?", async () => {
                  await jobDialog(
                    await api("/logs/delete", {
                      method: "POST",
                      body: { ids: null, filters: Object.fromEntries(p) },
                    }),
                  );
                  refresh();
                }),
              "danger",
            ),
          ]
        : []),
    ],
    rowActions: (r) => [button("Details", () => logDetail(r))],
    bulk: admin()
      ? [
          [
            "Delete selected",
            (ids) =>
              ask("Permanently delete " + ids.length + " logs?", () =>
                batchJobs("/logs/delete", ids, { filters: {} }),
              ),
          ],
        ]
      : null,
  });
}
async function logDetail(row) {
  const panel = el(
      "div",
      { class: "stack" },
      loading("Loading limited preview…"),
    ),
    popup = dialog("Call details", panel);
  try {
    const result = await api("/logs/" + row.id + "/preview");
    if (!popup.isConnected) return;
    const children = [
      el("pre", {}, result.preview),
      el(
        "div",
        { class: "actions" },
        button("Download full log", () =>
          directDownload("/logs/" + row.id + "/download", "mcp-log.json"),
        ),
      ),
    ];
    if (result.truncated)
      children.unshift(
        el(
          "p",
          { class: "notice" },
          "This log is large; only the first " +
            result.preview.length +
            " characters are shown. Download it for the full content.",
        ),
      );
    panel.replaceChildren(...children);
  } catch (error) {
    if (popup.isConnected)
      panel.replaceChildren(
        el("div", { class: "error", role: "alert" }, error.message),
      );
  }
}
async function profile(main, signal) {
  main.append(
    title(
      "Profile",
      "Manage your account, login sessions and client connections.",
    ),
  );
  const username = field("Username", me.username),
    email = field("Email", me.email || "", "email"),
    old = field("Current password", "", "password"),
    password = field("New password (optional)", "", "password");
  username.input.required = true;
  password.input.minLength = 10;
  const form = el(
    "form",
    { class: "card stack" },
    el("h2", {}, "Account details"),
    el(
      "div",
      { class: "form-grid" },
      username.node,
      email.node,
      old.node,
      password.node,
    ),
    el("button", { type: "submit", class: "primary" }, "Save profile"),
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    run(async () => {
      me = await api("/me", {
        method: "PATCH",
        body: {
          username: username.input.value,
          email: email.input.value || "",
          ...(password.input.value
            ? {
                current_password: old.input.value,
                password: password.input.value,
              }
            : {}),
        },
      });
      toast("Profile saved");
      refresh();
    });
  };
  main.append(form);
  main.append(connectionGuide());
  const sessions = await api("/me/sessions", { signal }),
    sessionItems = Array.isArray(sessions) ? sessions : sessions.items || [],
    otherSessions = sessionItems.filter((s) => !s.current),
    activeOthers = otherSessions.filter((s) => s.active);
  const revokeAll = button("Revoke all", () =>
      ask(
        "Revoke all login sessions except the current one? Other devices will need to log in again.",
        async () => {
          const result = await api("/me/sessions/revoke-others", {
            method: "POST",
          });
          toast("Revoked " + result.count + " sessions");
          refresh();
        },
      ),
    ),
    deleteAll = button(
      "Delete all",
      () =>
        ask(
          "Permanently delete all login session records except the current one? Other devices are logged out immediately. This cannot be undone.",
          async () => {
            const result = await api("/me/sessions/delete-others", {
              method: "POST",
            });
            toast("Permanently deleted " + result.count + " sessions");
            refresh();
          },
        ),
      "danger",
    );
  revokeAll.disabled = !activeOthers.length;
  deleteAll.disabled = !otherSessions.length;
  main.append(
    el(
      "section",
      { class: "card" },
      el(
        "div",
        { class: "toolbar" },
        el("h2", {}, "Login sessions"),
        el("div", { class: "actions" }, revokeAll, deleteAll),
      ),
      el(
        "p",
        { class: "muted" },
        "Revoking a session invalidates that login immediately; permanent deletion also removes the session record. Bulk actions do not affect the current session.",
      ),
      pagedList({
        items: sessionItems,
        key: "sessions",
        label: "Sessions",
        searchText: (s) =>
          [s.user_agent, s.id, s.ip_address, date(s.created_at)].join(" "),
        filters: [
          ["current", "Current session", (s) => s.current],
          ["active", "Active sessions", (s) => s.active],
          ["revoked", "Revoked", (s) => s.revoked],
        ],
        renderItem: (s) =>
          el(
            "div",
            { class: "toolbar session-row" },
            el(
              "div",
              { class: "session-details" },
              el(
                "div",
                { class: "actions" },
                s.current ? badge("Current session") : null,
                badge(s.revoked ? "Revoked" : s.active ? "Active" : "Expired"),
              ),
              el("div", {}, "Login IP: " + (s.ip_address || "Not recorded")),
              el(
                "div",
                { class: "session-agent" },
                "User-Agent: " + (s.user_agent || "Not recorded"),
              ),
              el(
                "div",
                { class: "muted" },
                "Login time: " + date(s.created_at),
              ),
            ),
            s.current
              ? null
              : el(
                  "div",
                  { class: "actions session-actions" },
                  s.active
                    ? button("Revoke session", () =>
                        ask(
                          "Revoke this login session? The device will need to log in again.",
                          async () => {
                            await api("/me/sessions/" + s.id, {
                              method: "DELETE",
                            });
                            toast("Session revoked");
                            refresh();
                          },
                        ),
                      )
                    : null,
                  button(
                    "Delete permanently",
                    () =>
                      ask(
                        "Permanently delete this login session and its record? The device is logged out immediately. This cannot be undone.",
                        async () => {
                          await api("/me/sessions/" + s.id + "/permanent", {
                            method: "DELETE",
                          });
                          toast("Session permanently deleted");
                          refresh();
                        },
                      ),
                    "danger",
                  ),
                ),
          ),
      }),
    ),
  );
  main.append(await credentialServices(signal));
}
function credentialServiceActions(service, state) {
  const personal = state.required && state.isolation === "user",
    actions = [];
  if (
    personal &&
    (["bearer", "basic", "api_key"].includes(state.auth_type) ||
      (state.auth_type === "oauth" && state.config_isolation === "user"))
  ) {
    actions.push(
      button(
        state.auth_type === "oauth"
          ? "OAuth configuration"
          : "Configure credentials",
        () => credentialDialog(service, refresh),
      ),
    );
  }
  if (
    personal &&
    state.auth_type === "oauth" &&
    state.action !== "configure_oauth"
  )
    actions.push(
      button("Authorise", () =>
        oauthDialog(service, false, refresh, "profile"),
      ),
    );
  return actions;
}
async function credentialServices(signal) {
  const body = el("div", { class: "list-items" }),
    foot = el("div", { class: "pagination" }),
    search = el("input", {
      type: "search",
      placeholder: "Search accessible services…",
      "aria-label": "Search services",
    }),
    form = el(
      "form",
      { class: "toolbar" },
      search,
      el("button", { type: "submit" }, "Search"),
    );
  const section = el(
    "section",
    { class: "card", "aria-label": "Service list" },
    el("h2", {}, "Accessible services"),
    form,
    body,
    foot,
  );
  let page = 1,
    total = 0,
    epoch = 0;
  const load = async () => {
    const request = ++epoch,
      query = new URLSearchParams({
        page: String(page),
        page_size: "50",
        q: search.value.trim(),
        enabled_only: "true",
      });
    body.replaceChildren(loading("Loading services and credential status…"));
    foot.replaceChildren();
    try {
      const result = await api("/mcps?" + query, { signal }),
        services = result.items || [];
      const statuses = services.length
        ? await api("/mcps/credentials/status-batch", {
            method: "POST",
            body: { ids: services.map((item) => item.id) },
            signal,
          })
        : { items: [] };
      if (request !== epoch || signal?.aborted) return;
      total = result.total || 0;
      const byId = new Map(statuses.items.map((item) => [item.id, item]));
      body.replaceChildren(
        ...services.map((service) => {
          const state = byId.get(service.id) || {};
          return el(
            "div",
            { class: "toolbar credential-service" },
            el(
              "div",
              { class: "credential-service-info" },
              el(
                "div",
                { class: "credential-service-name" },
                el("strong", {}, service.name),
                state.required
                  ? badge(credentialStateLabel(state.state))
                  : null,
                service.mode === "disabled" ? badge("disabled") : null,
              ),
              service.description
                ? el(
                    "p",
                    { class: "credential-service-description" },
                    service.description,
                  )
                : null,
              capabilitySummary(service),
            ),
            el(
              "div",
              { class: "actions" },
              badge(service.transport),
              button("View capabilities", () => mcpTools(service, false)),
              credentialServiceActions(service, state),
            ),
          );
        }),
      );
      if (!services.length)
        body.append(
          empty(
            "No matching services; contact an administrator if you have not been granted access.",
          ),
        );
      const previous = button("Previous", () => {
          page--;
          load();
        }),
        next = button("Next", () => {
          page++;
          load();
        });
      previous.disabled = page <= 1;
      next.disabled = page * 50 >= total;
      foot.append(
        el("span", { class: "total" }, total + " services in total"),
        previous,
        next,
      );
    } catch (error) {
      if (error.name !== "AbortError" && request === epoch)
        body.replaceChildren(
          el("div", { class: "error", role: "alert" }, error.message),
        );
    }
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    page = 1;
    load();
  });
  await load();
  return section;
}
function connectionGuide() {
  const endpoint = location.origin + "/mcp",
    command = "mcp-manager stdio --url " + endpoint;
  const copyBlock = (label, text) =>
    el(
      "div",
      { class: "stack" },
      el("h3", {}, label),
      el("pre", {}, text),
      button("Copy " + label, async () => {
        await navigator.clipboard.writeText(text);
        toast("Copied");
      }),
    );
  const http =
    "POST " +
    endpoint +
    '\nAuthorization: Bearer <your-token>\nMCP-Protocol-Version: 2026-07-28\nContent-Type: application/json\nAccept: application/json, text/event-stream\n\n{"jsonrpc":"2.0","id":"discover-1","method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{"name":"my-client","version":"1.0"},"io.modelcontextprotocol/clientCapabilities":{}}}}';
  const toml =
    '[mcp_servers.manager]\nurl = "' +
    endpoint +
    '"\nbearer_token_env_var = "MCP_MANAGER_TOKEN"';
  const json = pretty({
    mcpServers: {
      manager: {
        command: "mcp-manager",
        args: ["stdio", "--url", endpoint],
        env: { MCP_MANAGER_TOKEN: "<your-token>" },
      },
    },
  });
  const stdio =
    ["mmg", "mcp-manager", "mcp-manager-gateway"]
      .map((name) => name + " stdio --url " + endpoint)
      .join("\n") +
    "\n\n# Or pass the token explicitly (supported by every entry point)\n" +
    command +
    ' --token "<your-token>"';
  return el(
    "section",
    { class: "card" },
    el("h2", {}, "Connect an MCP client"),
    el(
      "p",
      { class: "notice" },
      'Start the MCP Manager gateway and keep it running, then connect your client. Create a token under "Access tokens" and replace the example placeholders.',
    ),
    tabPanels(
      [
        [
          "http",
          "HTTP access",
          el(
            "div",
            { class: "stack" },
            el(
              "p",
              {},
              "Clients that support Streamable HTTP can connect to this endpoint directly. Modern SDKs use server/discover automatically and fall back to the initialize handshake when connecting to older servers.",
            ),
            copyBlock("HTTP request example", http),
          ),
        ],
        [
          "codex",
          "Codex / client config",
          el(
            "div",
            { class: "stack" },
            el(
              "p",
              {},
              "Codex uses config.toml. Set MCP_MANAGER_TOKEN in the environment where Codex runs first; the configuration below reads the token from the environment variable.",
            ),
            copyBlock("Codex TOML", toml),
            el(
              "p",
              {},
              "Clients that use mcpServers JSON configuration can use the local stdio bridge. Merge the example below into the client configuration.",
            ),
            copyBlock("Client JSON", json),
          ),
        ],
        [
          "stdio",
          "Local stdio",
          el(
            "div",
            { class: "stack" },
            el(
              "p",
              {},
              "After installing MCP Manager with uv tool, run the commands below from any directory. mmg, mcp-manager and mcp-manager-gateway are equivalent entry points; pick any one. Set the MCP_MANAGER_TOKEN environment variable, or use the --token option.",
            ),
            copyBlock(
              "Environment variable example",
              'PowerShell:\n$env:MCP_MANAGER_TOKEN = "<your-token>"\n\nLinux / macOS:\nexport MCP_MANAGER_TOKEN="<your-token>"',
            ),
            copyBlock("Start command", stdio),
          ),
        ],
      ],
      { key: "connect_tab", label: "Client connection methods" },
    ),
    el(
      "div",
      { class: "notice", style: "margin-top:20px" },
      "The tool catalogue reads from the cache, so browsing it never starts a service. After adding or changing tools, ask an administrator to refresh the catalogue cache. Services are reclaimed after 24 hours idle by default, which administrators can adjust; exiting the stdio bridge releases that client's connection, while shared services remain available to other clients.",
    ),
  );
}
function aboutPanel(about) {
  const link = (label, url) =>
    el(
      "a",
      {
        href: url,
        target: "_blank",
        rel: "noopener noreferrer",
        class: "about-link",
      },
      label,
    );
  return el(
    "section",
    { class: "card about-card" },
    el(
      "div",
      { class: "about-heading" },
      el("div", {}, el("h2", {}, "MCP Manager Gateway")),
      el(
        "div",
        { class: "about-versions" },
        el(
          "div",
          { class: "about-version" },
          el("span", { class: "muted" }, "Version"),
          el("strong", {}, about.version),
        ),
      ),
    ),
    el(
      "div",
      { class: "about-links" },
      link("Project home", about.project_url),
      link("Issues", about.issues_url),
    ),
  );
}
async function settings(main, signal) {
  main.append(
    title(
      "Settings",
      "Configure account policy, anonymous access and operational maintenance.",
    ),
  );
  const original = await api("/settings", { signal });
  const fields = {},
    form = el("form", { class: "stack settings-form" }),
    settingPanels = [],
    translation = translationSettings(original.translation_config);
  const hints = {
    cors_origins:
      "Enter one origin per line, e.g. https://app.example.com. The default * lets external web pages from any origin use an access token to reach MCP; specify origins to restrict access. This only applies to MCP calls and connection renewal; the admin console still allows same-origin access only.",
    allowed_hosts:
      "One Host, IP or Host:port per line. * and 0.0.0.0 both allow all listening addresses; the default is *. Only the MCP and gateway APIs are checked; the control panel keeps using the existing same-origin rules.",
    idle_seconds:
      "Manages MCP service instances: an instance with no calls for this long is stopped automatically. Applies to lazy instances only and ignores lease reference counts; 0 means never reclaim on idle timeout.",
    connection_ttl_seconds:
      "Manages connections/leases/sessions: a lease (including bridges) is released automatically once there has been no heartbeat or MCP call for this long. Defaults to 43200 seconds (12 hours); 0 means expired leases are never released automatically. Bridge disconnect detection is controlled independently by the missed-heartbeat count below. The two timers are independent, and eager instances stay resident.",
    bridge_heartbeat_seconds:
      "A Bridge is the program that connects MMG to a client in stdio mode. The heartbeat interval must be an integer greater than 0 (1-86400 seconds), default 90 seconds; it renews the lease and syncs configuration, and heartbeats are still sent at this interval even when disconnect detection is disabled. Existing Bridges adopt the new interval after their next heartbeat.",
    bridge_missed_heartbeats:
      "Default 3: after 3 consecutive missed heartbeat intervals the Bridge is considered disconnected and dropped (about 270 seconds at a 90-second interval). 0 disables Bridge disconnect detection; heartbeats are still sent and the connection lifetime applies independently. Disabling detection takes effect immediately; after re-enabling, existing connections adopt the new count after their next heartbeat.",
    startup_failure_threshold:
      "Calls and capability catalogue refreshes share one consecutive-failure counter; a service is marked failed and its catalogue cleared only when the threshold is reached. Any successful call or full catalogue refresh resets it; below the threshold the last successful catalogue is kept and the failure reason is shown.",
    log_retention_days:
      "Controls call logs only. The default 0 keeps them indefinitely; set to 7 to automatically purge call records older than 7 days, and daily files that become empty are deleted automatically.",
    audit_log_retention_days:
      "Controls audit logs only. The default 0 keeps them indefinitely; set to 7 to automatically purge audit records older than 7 days, and the purge itself is recorded in the audit trail.",
  };
  const defs = [
    [
      "Basic settings",
      [
        ["title", "Site name", "text"],
        ["registration_enabled", "Allow registration", "check"],
        ["allowed_hosts", "Allowed listening Host / IP list", "hosts"],
        ["jwt_days", "Login validity (days, 0 for never expires)", "number"],
        ["cors_origins", "Origins allowed for cross-origin access", "origins"],
      ],
    ],
    [
      "Runtime and logs",
      [
        ["idle_seconds", "Default idle reclaim time (seconds)", "number"],
        [
          "connection_ttl_seconds",
          "Default connection lifetime (seconds)",
          "number",
        ],
        [
          "bridge_heartbeat_seconds",
          "Default Bridge heartbeat interval (seconds)",
          "number",
        ],
        ["bridge_missed_heartbeats", "Bridge missed-heartbeat count", "number"],
        [
          "startup_failure_threshold",
          "Consecutive failure threshold",
          "number",
        ],
        [
          "log_retention_days",
          "Call log retention days (0 for unlimited)",
          "number",
        ],
        [
          "audit_log_retention_days",
          "Audit log retention days (0 for unlimited)",
          "number",
        ],
        ["refresh_enabled", "Scheduled tool cache refresh", "check"],
        ["refresh_cron", "Refresh cron expression", "text"],
        ["timezone", "Time zone", "text"],
      ],
    ],
  ];
  for (const [heading, list] of defs) {
    const card = el("section", { class: "card" }, el("h2", {}, heading)),
      grid = el("div", { class: "form-grid settings-grid" });
    for (const [k, label, type] of list) {
      const f =
        type === "check"
          ? check(label, original[k])
          : field(
              label,
              ["origins", "hosts"].includes(type)
                ? (original[k] ?? ["*"]).join("\n")
                : original[k],
              ["origins", "hosts"].includes(type) ? "textarea" : type,
              hints[k] || "",
            );
      fields[k] = [f.input, type];
      if (
        [
          "idle_seconds",
          "connection_ttl_seconds",
          "bridge_heartbeat_seconds",
          "bridge_missed_heartbeats",
          "startup_failure_threshold",
        ].includes(k)
      )
        f.node.classList.add("span2");
      if (hints[k]) {
        f.input.setAttribute("aria-label", label);
        const hint = f.node.querySelector("small");
        hint.id = "settings-hint-" + k;
        f.input.setAttribute("aria-describedby", hint.id);
      }
      if (k === "title") f.node.classList.add("site-title-field");
      if (k === "jwt_days") f.node.classList.add("settings-duration");
      if (type === "number") {
        f.input.min = [
          "startup_failure_threshold",
          "bridge_heartbeat_seconds",
        ].includes(k)
          ? 1
          : 0;
        f.input.required = true;
        if (
          ["startup_failure_threshold", "bridge_missed_heartbeats"].includes(k)
        )
          f.input.max = 100;
        if (k === "bridge_heartbeat_seconds") f.input.max = 86400;
      }
      if (!["cors_origins", "allowed_hosts"].includes(k)) grid.append(f.node);
    }
    if (heading === "Basic settings") {
      card.classList.add("settings-basic");
      const titleGroup = el(
        "div",
        { class: "settings-row" },
        grid.querySelector(".site-title-field"),
      );
      const corsGroup = el(
          "div",
          { class: "settings-row" },
          fields.cors_origins[0].parentElement,
        ),
        hostsGroup = el(
          "div",
          { class: "settings-row" },
          fields.allowed_hosts[0].parentElement,
        );
      card.append(titleGroup, grid, hostsGroup, corsGroup);
    } else card.append(grid);
    if (heading === "Runtime and logs")
      card.append(
        button("Preview upcoming run times", async () =>
          detail(
            "Schedule",
            await api("/settings/cron-preview", {
              method: "POST",
              body: {
                expression: fields.refresh_cron[0].value,
                timezone: fields.timezone[0].value,
              },
            }),
          ),
        ),
      );
    settingPanels.push([
      heading === "Basic settings" ? "basic" : "runtime",
      heading,
      card,
    ]);
  }
  const allowAnonymous = check(
      "Allow anonymous access",
      !original.token_auth_enabled,
    ),
    allowAnonymousHint = el(
      "small",
      { id: "settings-hint-token_auth_enabled" },
      "When enabled, requests without a token can access the authorised services in scope; clients with a configured token are unaffected. Off by default.",
    );
  allowAnonymous.input.setAttribute("aria-describedby", allowAnonymousHint.id);
  fields.token_auth_enabled = [allowAnonymous.input, "inverse-check"];
  const scope = await grants({
      scope_mode: original.anonymous_scope_mode,
      mcp_ids: original.anonymous_mcp_ids,
    }),
    scopePrompt = el(
      "p",
      { class: "muted", "aria-live": "polite" },
      "Enable anonymous access first",
    );
  const syncAnonymousScope = () => {
    const enabled = allowAnonymous.input.checked;
    scope.node
      .querySelectorAll("input,select,textarea,button")
      .forEach((node) => (node.disabled = !enabled));
    scope.node.style.opacity = enabled ? "" : "0.55";
    scope.node.setAttribute("aria-disabled", String(!enabled));
    scopePrompt.hidden = enabled;
  };
  allowAnonymous.input.addEventListener("change", syncAnonymousScope);
  syncAnonymousScope();
  settingPanels.push([
    "anonymous",
    "Anonymous access",
    el(
      "section",
      { class: "card" },
      el("h2", {}, "Anonymous access"),
      el("div", { class: "stack" }, allowAnonymous.node, allowAnonymousHint),
      el("h3", {}, "Anonymous access scope"),
      el(
        "p",
        { class: "notice" },
        "This scope only applies when anonymous access is enabled",
      ),
      scopePrompt,
      scope.node,
    ),
  ]);
  settingPanels.push(["translation", "Translation", translation.node]);
  settingPanels.push([
    "network",
    "Network and proxy",
    await outboundSettings(signal),
  ]);
  const about = el("div", {}, el("h2", {}, "About"), loading());
  const loadAbout = async () => {
    try {
      const content = aboutPanel(await api("/about", { signal }));
      about.replaceChildren(content);
    } catch (e) {
      if (e.name === "AbortError") return;
      about.replaceChildren(
        el("h2", {}, "About"),
        el("p", { class: "error", role: "alert" }, e.message),
        button("Retry", loadAbout),
      );
    }
  };
  settingPanels.push([
    "storage",
    "Storage governance",
    storageSettings(signal),
  ]);
  settingPanels.push([
    "embedding",
    "Tool search",
    await embeddingSettings(signal),
  ]);
  const aboutLabel = "About";
  settingPanels.push(["about", aboutLabel, about]);
  const err = el("div", { class: "error", hidden: true }),
    submit = el(
      "button",
      { type: "submit", class: "primary" },
      "Save settings",
    );
  const saveActions = el("div", { class: "actions settings-save" }, submit);
  form.append(
    tabPanels(settingPanels, {
      key: "settings_tab",
      label: "Settings categories",
      onChange: (id) => {
        saveActions.hidden = id === "network";
        err.hidden = true;
      },
    }),
    err,
    saveActions,
  );
  form.onsubmit = async (e) => {
    e.preventDefault();
    submit.disabled = true;
    err.hidden = true;
    try {
      const payload = {};
      for (const [k, [input, type]] of Object.entries(fields))
        payload[k] =
          type === "check"
            ? input.checked
            : type === "inverse-check"
              ? !input.checked
              : type === "number"
                ? Number(input.value)
                : ["origins", "hosts"].includes(type)
                  ? input.value
                      .split(/[\n,]+/)
                      .map((x) => x.trim())
                      .filter(Boolean)
                  : input.value;
      const s = scope.value();
      payload.anonymous_scope_mode = s.scope_mode;
      payload.anonymous_mcp_ids = s.mcp_ids;
      payload.translation_config = translation.value();
      await api("/settings", { method: "PATCH", body: payload });
      bootstrap.title = payload.title;
      const previousTranslation = translationConfig;
      translationConfig = normalizeTranslationConfig(
        payload.translation_config,
      );
      if (!translationConfig.enabled && previousTranslation.enabled)
        await disableTranslation(previousTranslation);
      await refresh();
      if (translationConfig.enabled) {
        const applied = await applyTranslation(
          translationConfig,
          preferredTranslationTarget(translationConfig),
        );
        applied.warnings.forEach((message) => toast(message, "warning"));
      }
      toast("Settings saved");
    } catch (x) {
      err.textContent = x.message;
      err.hidden = false;
    } finally {
      submit.disabled = false;
    }
  };
  main.append(form);
  await loadAbout();
}
async function render() {
  abort?.abort();
  clearTimeout(refreshTimer);
  abort = new AbortController();
  if (!me) return;
  const current = route().name;
  if (selectionPage !== current) {
    resetTableSelection();
    selectionPage = current;
  }
  if (nav.find((x) => x[0] === current)?.[3] && !admin()) {
    navigate("dashboard");
    return;
  }
  const main = shell();
  const spinner = loading();
  main.append(spinner);
  try {
    const pages = {
      dashboard,
      mcps,
      proposals,
      tokens,
      leases: (node, signal) => connectionLeases(node, signal, me),
      logs,
      "audit-logs": auditLogs,
      users,
      profile,
      settings,
    };
    await (pages[current] || dashboard)(main, abort.signal);
    spinner.remove();
  } catch (e) {
    spinner.remove();
    if (e.name === "AbortError") return;
    if (e.status === 401) {
      me = null;
      auth();
      return;
    }
    main.append(
      el(
        "div",
        { class: "card stack" },
        el("div", { class: "error", role: "alert" }, e.message),
        button("Retry", refresh),
      ),
    );
  }
}
async function start() {
  try {
    bootstrap = await api("/bootstrap");
    document.title = bootstrap.title || "MCP Manager";
    try {
      me = await api("/me");
    } catch (e) {
      if (e.status !== 401) throw e;
    }
    if (me) {
      await openSession();
    } else auth(!bootstrap.initialized);
  } catch (e) {
    $("#app").replaceChildren(
      el(
        "div",
        { class: "auth" },
        el(
          "section",
          { class: "card stack" },
          el("h1", {}, "Unable to connect"),
          el("div", { class: "error" }, e.message),
          button("Retry", start),
        ),
      ),
    );
  }
}
window.addEventListener("hashchange", () => {
  document.querySelectorAll("dialog").forEach((d) => d.close());
  run(render);
});
document.addEventListener("keydown", (e) => {
  if (document.body.classList.contains("menu-open")) {
    if (e.key === "Escape") {
      e.preventDefault();
      setDrawer(false);
    }
    if (e.key === "Tab") {
      const nodes = [...$(".sidebar").querySelectorAll("a,button")].filter(
        (n) => n.getClientRects().length,
      );
      const first = nodes[0],
        last = nodes.at(-1);
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }
});
enableTableDragging();
start();
window.addEventListener("resize", syncNavigation);
document.addEventListener("session-expired", () => {
  abort?.abort();
  me = null;
  document.querySelectorAll("dialog").forEach((d) => d.close());
  auth();
  toast("Your session has expired; please log in again.", "warning");
});
