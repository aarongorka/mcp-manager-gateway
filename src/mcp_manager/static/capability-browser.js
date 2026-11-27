import {
  api,
  button,
  dialog,
  el,
  empty,
  loading,
  renderFullJson,
} from "./core.js";

export const CAPABILITY_PAGE_SIZE = 50;
export const capabilityKinds = [
  ["tools", "Tools"],
  ["resources", "Resources"],
  ["prompts", "Prompts"],
  ["templates", "Resource templates"],
];

export function capabilityListUrl(
  resource,
  { kind = "tools", q = "", cursor = null, limit = CAPABILITY_PAGE_SIZE } = {},
) {
  const params = new URLSearchParams({
    kind,
    q,
    limit: String(Math.min(CAPABILITY_PAGE_SIZE, Math.max(1, limit))),
  });
  if (cursor) params.set("cursor", cursor);
  return resource + "?" + params;
}

export function capabilityDetailUrl(resource, kind, item) {
  const name =
    typeof item === "string"
      ? item
      : kind === "resources"
        ? item.uri
        : kind === "templates"
          ? item.uriTemplate
          : item.name;
  return (
    resource + "/" + encodeURIComponent(kind) + "/" + encodeURIComponent(name)
  );
}

function toolAnnotationHeading(item) {
  const value = item.annotations;
  const annotations =
    value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const title =
    typeof annotations.title === "string" ? annotations.title.trim() : "";
  const badges = [
    ["readOnlyHint", "Read-only", "good"],
    ["destructiveHint", "Destructive", "bad"],
    ["idempotentHint", "Idempotent", "blue"],
    ["openWorldHint", "Open world", "orange"],
  ]
    .filter(([key]) => annotations[key] === true)
    .map(([, label, color]) =>
      el(
        "span",
        {
          class: "badge " + color,
          title: "Declared by upstream, not guaranteed by the gateway",
        },
        label,
      ),
    );
  return {
    subtitle: title
      ? el("span", { class: "muted capability-subtitle" }, title)
      : null,
    badges: badges.length
      ? el("div", { class: "capability-annotations" }, ...badges)
      : null,
  };
}

export function capabilityBrowser({
  resource,
  signal,
  title = "Capability catalogue",
  initialKind = "tools",
  onTool,
  actions = [],
  refreshAction,
}) {
  const owned = new AbortController();
  if (signal) {
    if (signal.aborted) owned.abort();
    else signal.addEventListener("abort", () => owned.abort(), { once: true });
  }
  let kind = initialKind,
    q = "",
    epoch = 0,
    current = null,
    cursors = [null],
    page = 0,
    data = { items: [], total: 0, next_cursor: null };
  const tabs = el("div", {
    class: "tabs capability-tabs",
    role: "tablist",
    "aria-label": "Capability type",
  });
  const search = el("input", {
    type: "search",
    placeholder: "Search current capabilities…",
    "aria-label": "Search current capabilities",
  });
  const form = el(
    "form",
    { class: "toolbar capability-toolbar" },
    search,
    el("button", { type: "submit" }, "Search"),
  );
  const body = el("div", { class: "capability-list", "aria-live": "polite" });
  const foot = el("div", { class: "pagination capability-pagination" });
  if (refreshAction)
    actions = [
      button("Refresh discovery cache", async () => {
        try {
          await refreshAction();
        } catch (error) {
          body.replaceChildren(
            el("div", { class: "error", role: "alert" }, error.message),
          );
          foot.replaceChildren();
          throw error;
        }
        page = 0;
        cursors = [null];
        await load();
      }),
      ...actions,
    ];
  const shell = el(
    "div",
    { class: "stack capability-browser", role: "region" },
    actions.length
      ? el("div", { class: "actions capability-actions" }, ...actions)
      : null,
    tabs,
    form,
    body,
    foot,
  );
  const popup = dialog(title, shell);
  popup.addEventListener("close", () => owned.abort(), { once: true });

  function nameOf(item) {
    return item.name || item.uri || item.uriTemplate || "Unnamed capability";
  }
  function tabState() {
    const label =
      capabilityKinds.find(([value]) => value === kind)?.[1] || "Capability";
    shell.setAttribute("aria-label", label + " list");
    search.setAttribute("aria-label", "Search " + label);
    form.setAttribute("aria-label", label + " filter");
    [...tabs.children].forEach((node) => {
      const selected = node.dataset.kind === kind;
      node.classList.toggle("active", selected);
      node.setAttribute("aria-selected", String(selected));
      node.tabIndex = selected ? 0 : -1;
    });
  }
  async function showDefinition(item, card, control) {
    const shown = card.querySelector(
      '.capability-definition[data-loaded="true"]',
    );
    if (shown) {
      shown.remove();
      control.querySelector(".button-label").textContent =
        "View full definition";
      control.setAttribute("aria-expanded", "false");
      return;
    }
    const request = ++epoch;
    current?.abort();
    current = new AbortController();
    const relay = () => current.abort();
    owned.signal.addEventListener("abort", relay, { once: true });
    control.disabled = true;
    control.setAttribute("aria-busy", "true");
    let area = card.querySelector(".capability-definition");
    if (!area) {
      area = el("div", { class: "capability-definition" });
      card.append(area);
    }
    area.replaceChildren(loading("Fetching full definition…"));
    try {
      const value = await api(capabilityDetailUrl(resource, kind, item), {
        signal: current.signal,
      });
      if (request !== epoch || owned.signal.aborted || !card.isConnected)
        return;
      const output = el("pre");
      area.replaceChildren(output);
      await renderFullJson(output, value, { signal: current.signal });
      if (request !== epoch || owned.signal.aborted) return;
      area.dataset.loaded = "true";
      control.querySelector(".button-label").textContent =
        "Collapse definition";
      control.setAttribute("aria-expanded", "true");
      if (kind === "tools" && onTool)
        card.querySelector("[data-test-tool]")?.removeAttribute("disabled");
    } catch (error) {
      if (error.name !== "AbortError" && request === epoch)
        area.replaceChildren(
          el("div", { class: "error", role: "alert" }, error.message),
        );
    } finally {
      owned.signal.removeEventListener("abort", relay);
      if (request === epoch) {
        control.disabled = false;
        control.removeAttribute("aria-busy");
      }
    }
  }
  function render() {
    body.replaceChildren();
    if (data.cache_error)
      body.append(
        el("div", { class: "error", role: "alert" }, data.cache_error),
      );
    if (data.refresh_required)
      body.append(
        el(
          "p",
          { class: "notice capability-cache-hint" },
          'An old discovery cache was detected. Click "Refresh discovery cache" to update the capability catalogue.',
        ),
      );
    for (const item of data.items.slice(0, CAPABILITY_PAGE_SIZE)) {
      const card = el("article", { class: "card capability-card" });
      const detailButton = button("View full definition", () =>
        showDefinition(item, card, detailButton),
      );
      detailButton.setAttribute("aria-expanded", "false");
      const annotations = kind === "tools" ? toolAnnotationHeading(item) : {};
      card.append(
        el(
          "div",
          { class: "capability-heading" },
          el(
            "div",
            { class: "capability-identity" },
            el("strong", { class: "capability-name" }, nameOf(item)),
            annotations.subtitle,
          ),
          annotations.badges,
        ),
        el(
          "p",
          { class: "muted" },
          item.description || item.mimeType || "No description",
        ),
        el(
          "div",
          { class: "actions" },
          detailButton,
          kind === "tools" && onTool
            ? button("Test call", async () => {
                const definition = await api(
                  capabilityDetailUrl(resource, kind, item),
                  { signal: owned.signal },
                );
                onTool(definition);
              })
            : null,
        ),
      );
      body.append(card);
    }
    if (!data.items.length)
      body.append(
        empty(q ? "No matching capabilities." : "No capabilities to display."),
      );
    foot.replaceChildren();
    const previous = button("Previous", () => {
      if (page) {
        page--;
        load();
      }
    });
    const next = button("Next", () => {
      if (data.next_cursor) {
        page++;
        cursors[page] = data.next_cursor;
        load();
      }
    });
    previous.disabled = page === 0;
    next.disabled = !data.next_cursor;
    foot.append(
      el(
        "span",
        { class: "total" },
        data.total + " items · page " + (page + 1),
      ),
      previous,
      next,
    );
  }
  async function load() {
    const request = ++epoch;
    current?.abort();
    current = new AbortController();
    const relay = () => current.abort();
    owned.signal.addEventListener("abort", relay, { once: true });
    body.setAttribute("aria-busy", "true");
    body.replaceChildren(loading("Loading capability summary…"));
    foot.replaceChildren();
    try {
      const result = await api(
        capabilityListUrl(resource, { kind, q, cursor: cursors[page] }),
        { signal: current.signal },
      );
      if (request !== epoch || owned.signal.aborted || !popup.isConnected)
        return;
      data = result;
      render();
    } catch (error) {
      if (error.name !== "AbortError" && request === epoch)
        body.replaceChildren(
          el(
            "div",
            { class: "empty" },
            el("p", { class: "error" }, error.message),
            button("Retry", load),
          ),
        );
    } finally {
      owned.signal.removeEventListener("abort", relay);
      if (request === epoch) body.removeAttribute("aria-busy");
    }
  }
  for (const [value, label] of capabilityKinds) {
    const tab = button(label, () => {
      if (kind === value) return;
      kind = value;
      page = 0;
      cursors = [null];
      tabState();
      load();
    });
    tab.dataset.kind = value;
    tab.setAttribute("role", "tab");
    tabs.append(tab);
  }
  tabState();
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    q = search.value.trim();
    page = 0;
    cursors = [null];
    load();
  });
  load();
  return popup;
}
