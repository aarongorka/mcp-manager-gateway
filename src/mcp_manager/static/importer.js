import {
  el,
  api,
  button,
  toast,
  field,
  selectField,
  jsonField,
  dialog,
  formDialog,
  detail,
  pretty,
  badge,
  empty,
  jobDialog,
} from "./core.js";
const channels = [
  ["generic", "Generic MCP JSON"],
  ["codex", "Codex"],
  ["claude", "Claude"],
  ["dsh", "DSH"],
];
export function importPage(entries, q = "", page = 1, pageSize = 50) {
  const query = q.trim().toLocaleLowerCase(),
    matching = query
      ? entries.filter((entry) =>
          [
            entry.item?.name,
            entry.item?.slug,
            entry.item?.description,
            entry.status,
          ]
            .join(" ")
            .toLocaleLowerCase()
            .includes(query),
        )
      : entries;
  const pages = Math.max(1, Math.ceil(matching.length / pageSize)),
    current = Math.min(pages, Math.max(1, page));
  return {
    items: matching.slice((current - 1) * pageSize, current * pageSize),
    total: matching.length,
    page: current,
    pages,
  };
}
const examples = {
  generic: pretty({
    mcpServers: { example: { command: "uv", args: ["run", "server.py"] } },
  }),
  codex: '[mcp_servers.example]\ncommand = "uv"\nargs = ["run", "server.py"]',
  claude: pretty({
    mcpServers: { example: { command: "node", args: ["server.js"] } },
  }),
  dsh: pretty({
    version: 1,
    entries: [
      {
        name: "example",
        type: "http",
        url: "https://example.com/mcp",
        disabled: false,
      },
    ],
  }),
};
export async function mcpImport(refresh) {
  let entries = [],
    serial = 0,
    active = 0,
    done = 0,
    total = 0,
    jsonDirty = false,
    editorSynced = false,
    closed = false,
    revision = 0,
    scanEpoch = 0,
    page = 1,
    drawTimer;
  const abort = new AbortController(),
    channel = selectField("Configuration source", "generic", channels),
    raw = field(
      "Raw configuration",
      examples.generic,
      "textarea",
      "Paste raw configuration, upload a file, or scan client configurations on the server.",
    );
  raw.input.className = "json";
  const file = el("input", {
      type: "file",
      accept: ".json,.toml,.txt,.yml,.yaml",
      "aria-label": "Upload configuration file",
    }),
    sourceBox = el("div", { class: "stack" }),
    errors = el("div", { class: "error", hidden: true, role: "alert" }),
    rows = el("div", { class: "stack" }),
    summary = el("p", { class: "muted", role: "status" }),
    progress = el("p", { class: "notice", hidden: true, role: "status" }),
    entrySearch = field("Search services to import", "", "search"),
    entryPager = el("div", { class: "pagination" });
  const unified = jsonField(
      "Services to import (JSON)",
      [],
      'This is the full configuration of the import list. After editing, click "Apply JSON changes"; earlier diagnostics are invalidated immediately.',
    ),
    conflict = selectField("Name conflict handling", "skip", [
      ["skip", "Skip existing services"],
      ["replace", "Replace existing services"],
      ["copy", "Create copies"],
    ]);
  function isCurrent(snapshot) {
    if (closed) return false;
    if (snapshot !== revision || jsonDirty) {
      toast("Configuration changed; stale operation result ignored");
      return false;
    }
    return true;
  }
  function showImportResult(title, result) {
    const job = result.refresh_job;
    dialog(
      title,
      el(
        "div",
        { class: "stack" },
        job
          ? el(
              "p",
              { class: "notice" },
              "Background tool cache refresh submitted. Check the job results to confirm the tool catalogue is ready; failures are listed individually.",
            )
          : null,
        el("pre", {}, pretty(result)),
        job ? button("View cache refresh job", () => jobDialog(job)) : null,
      ),
    );
  }
  function showError(e) {
    errors.textContent = e instanceof Error ? e.message : pretty(e);
    errors.hidden = false;
  }
  function ensure() {
    if (jsonDirty)
      throw new Error("Please apply the services-to-import JSON changes first");
    if (!entries.length)
      throw new Error("Please parse the configuration first");
  }
  function invalidate(entry) {
    entry.revision++;
    entry.snapshot = null;
    entry.status = "Not diagnosed";
    entry.error = "";
  }
  function sync() {
    jsonDirty = false;
    editorSynced = false;
  }
  function syncEditor() {
    unified.input.value = pretty(entries.map((x) => x.item));
    jsonDirty = false;
    editorSynced = true;
  }
  function make(item) {
    return {
      id: ++serial,
      item: structuredClone(item),
      revision: 0,
      status: "Not diagnosed",
      snapshot: null,
      error: "",
    };
  }
  function add(items) {
    revision++;
    entries.push(...items.map(make));
    sync();
    draw();
  }
  function validate(items) {
    if (!Array.isArray(items))
      throw new Error("Import configuration must be an array");
    for (const x of items)
      if (
        !x ||
        typeof x !== "object" ||
        !x.name ||
        !["stdio", "streamable-http", "sse", "rest"].includes(x.transport) ||
        !x.config ||
        typeof x.config !== "object"
      )
        throw new Error(
          "Each service needs a name, a valid transport and a config object",
        );
    return items;
  }
  unified.input.addEventListener("input", () => {
    revision++;
    jsonDirty = true;
    draw();
  });
  entrySearch.input.addEventListener("input", () => {
    clearTimeout(drawTimer);
    drawTimer = setTimeout(() => {
      page = 1;
      draw();
    }, 200);
  });
  function draw() {
    const view = importPage(entries, entrySearch.input.value, page);
    page = view.page;
    summary.textContent =
      entries.length +
      " services to import · " +
      view.total +
      " matching · " +
      entries.filter((x) => x.status === "Diagnosed").length +
      " verified";
    rows.replaceChildren();
    if (!view.items.length) {
      rows.append(
        empty(
          entries.length
            ? "No matching services."
            : "Parse the raw configuration, then review and edit services here.",
        ),
      );
    }
    for (const entry of view.items) {
      const item = entry.item,
        diagnose = button(
          entry.status === "Diagnosing"
            ? "Diagnosing…"
            : "Diagnose / discover tools",
          () => diagnoseOne(entry),
        );
      diagnose.disabled =
        entry.status === "Diagnosing" || active >= 3 || jsonDirty;
      rows.append(
        el(
          "article",
          { class: "card import-entry", "data-entry-id": entry.id },
          el(
            "div",
            { class: "actions" },
            el("strong", {}, item.name),
            badge(item.transport),
            badge(entry.status),
            button("Edit configuration", () => edit(entry)),
            button(
              "Remove",
              () => {
                ensure();
                if (entry.status === "Diagnosing")
                  throw new Error(
                    "Please wait for this service diagnosis to finish before removing it",
                  );
                revision++;
                entries = entries.filter((x) => x !== entry);
                invalidate(entry);
                sync();
                draw();
              },
              "danger",
            ),
          ),
          el("p", { class: "muted" }, item.description || item.slug || ""),
          entry.error ? el("p", { class: "error" }, entry.error) : null,
          el(
            "div",
            { class: "actions" },
            diagnose,
            entry.snapshot
              ? button("View capability summary", () =>
                  detail(item.name + " · Diagnostic summary", {
                    tool_count:
                      entry.snapshot.tool_count ??
                      entry.snapshot.tools?.length ??
                      0,
                    resource_count:
                      entry.snapshot.resource_count ??
                      entry.snapshot.resources?.length ??
                      0,
                    prompt_count:
                      entry.snapshot.prompt_count ??
                      entry.snapshot.prompts?.length ??
                      0,
                    template_count:
                      entry.snapshot.template_count ??
                      entry.snapshot.templates?.length ??
                      0,
                    cache_error: entry.snapshot.cache_error || null,
                  }),
                )
              : null,
          ),
        ),
      );
    }
    entryPager.replaceChildren();
    const previous = button("Previous", () => {
        page--;
        draw();
      }),
      next = button("Next", () => {
        page++;
        draw();
      });
    previous.disabled = page <= 1;
    next.disabled = page >= view.pages;
    entryPager.append(
      el("span", { class: "total" }, "Page " + page + " / " + view.pages),
      previous,
      next,
    );
  }
  function edit(entry) {
    ensure();
    const json = jsonField(
      "Service configuration (JSON)",
      entry.item,
      "Name, transport, authentication and all extended configuration can be edited. Re-diagnosis is required after saving.",
    );
    formDialog("Edit service to import", [json.node], async () => {
      revision++;
      entry.item = validate([json.value()])[0];
      invalidate(entry);
      sync();
      draw();
    });
  }
  async function parse(
    data = raw.input.value,
    sourceChannel = channel.input.value,
  ) {
    if (jsonDirty)
      throw new Error("Please apply the services-to-import JSON changes first");
    if (sourceChannel !== channel.input.value)
      throw new Error(
        "Configuration source has changed; please rescan or reload",
      );
    const snapshot = revision;
    errors.hidden = true;
    const result = await api("/mcps/import-preview", {
      method: "POST",
      body: { data, channel: sourceChannel },
      signal: abort.signal,
    });
    if (!isCurrent(snapshot)) return;
    if (result.errors?.length) showError(result.errors);
    add(result.items || []);
    return result;
  }
  async function diagnoseOne(entry, batch = false) {
    ensure();
    if (active >= 3 || entry.status === "Diagnosing") return;
    const revision = entry.revision;
    entry.status = "Diagnosing";
    entry.error = "";
    active++;
    draw();
    try {
      const snapshot = await api("/mcps/diagnose", {
        method: "POST",
        body: {
          transport: entry.item.transport,
          config: entry.item.config,
          summary: true,
        },
        signal: abort.signal,
      });
      if (entry.revision === revision) {
        entry.snapshot = snapshot;
        entry.status = snapshot.cache_error ? "Diagnosis failed" : "Diagnosed";
        entry.error = snapshot.cache_error || "";
      }
    } catch (e) {
      if (entry.revision === revision) {
        entry.status =
          e.name === "AbortError" ? "Cancelled" : "Diagnosis failed";
        entry.error = e.name === "AbortError" ? "" : e.message;
      }
    } finally {
      active--;
      if (batch) done++;
      if (!closed) {
        progress.textContent =
          "Diagnostic progress " +
          done +
          " / " +
          total +
          " · " +
          active +
          " running (up to 3 concurrently)";
        draw();
      }
    }
  }
  async function diagnoseAll() {
    ensure();
    if (active)
      throw new Error("Please wait for the current diagnosis to finish");
    const queue = [...entries];
    total = queue.length;
    done = 0;
    progress.hidden = false;
    const worker = async () => {
      while (queue.length && !closed) {
        const next = queue.shift();
        if (!entries.includes(next)) {
          done++;
          continue;
        }
        await diagnoseOne(next, true);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (!closed)
      toast("All diagnoses finished; please check the individual results");
  }
  channel.input.addEventListener("change", () => {
    revision++;
    scanEpoch++;
    sourceBox.replaceChildren();
    errors.hidden = true;
  });
  raw.input.addEventListener("input", () => revision++);
  const scan = button("Scan configuration locations", async () => {
    const requestChannel = channel.input.value,
      epoch = ++scanEpoch;
    errors.hidden = true;
    sourceBox.replaceChildren(el("p", { role: "status" }, "Scanning…"));
    try {
      const result = await api(
        "/mcps/import-sources?channel=" + encodeURIComponent(requestChannel),
        { signal: abort.signal },
      );
      if (
        closed ||
        epoch !== scanEpoch ||
        requestChannel !== channel.input.value
      )
        return;
      sourceBox.replaceChildren();
      if (result.sources?.length === 1) {
        revision++;
        raw.input.value = result.sources[0].content;
      }
      if (result.errors?.length) showError(result.errors);
      if (!result.sources?.length)
        sourceBox.append(
          empty(
            "No readable configuration files found; paste or upload directly.",
          ),
        );
      for (const source of result.sources || [])
        sourceBox.append(
          el(
            "div",
            { class: "card stack" },
            el("strong", { class: "code" }, source.path),
            button("Load raw configuration", () => {
              if (channel.input.value !== requestChannel) return;
              revision++;
              raw.input.value = source.content;
              toast("Loaded; click Parse configuration");
            }),
            button("Parse this file and append", () =>
              parse(source.content, requestChannel),
            ),
          ),
        );
    } catch (e) {
      if (epoch === scanEpoch && !closed) {
        sourceBox.replaceChildren();
        throw e;
      }
    }
  });
  file.onchange = async () => {
    const snapshot = revision,
      requestChannel = channel.input.value;
    try {
      if (file.files[0]) {
        const content = await file.files[0].text();
        if (
          closed ||
          snapshot !== revision ||
          requestChannel !== channel.input.value
        )
          return;
        revision++;
        raw.input.value = content;
        toast("File loaded; click Parse configuration");
      }
    } catch (e) {
      showError(e);
    }
  };
  const parseButton = button(
    "Parse configuration",
    async () => {
      parseButton.disabled = true;
      try {
        await parse();
      } finally {
        parseButton.disabled = false;
      }
    },
    "primary",
  );
  const sourcePanel = el(
    "section",
    { class: "stack" },
    el("h3", {}, "1. Get raw configuration"),
    channel.node,
    el(
      "div",
      { class: "actions" },
      file,
      scan,
      button("Load source example", () => {
        revision++;
        raw.input.value = examples[channel.input.value];
      }),
    ),
    raw.node,
    parseButton,
    sourceBox,
  );
  const apply = button("Apply JSON changes", () => {
    const items = validate(unified.value());
    revision++;
    entries = items.map(make);
    sync();
    draw();
    toast("Configuration updated; diagnostic results invalidated");
  });
  const editor = el(
    "details",
    {},
    el("summary", {}, "Unified JSON editor"),
    unified.node,
    apply,
  );
  editor.addEventListener("toggle", () => {
    if (editor.open && !editorSynced) syncEditor();
  });
  const listPanel = el(
    "section",
    { class: "stack" },
    el("h3", {}, "2. Review, edit and diagnose"),
    summary,
    entrySearch.node,
    el(
      "div",
      { class: "actions" },
      button("Diagnose all services", diagnoseAll),
      button("Deduplicate", async () => {
        ensure();
        const snapshot = revision;
        const result = await api("/mcps/import-deduplicate", {
          method: "POST",
          body: { data: entries.map((x) => x.item) },
          signal: abort.signal,
        });
        if (!isCurrent(snapshot)) return;
        revision++;
        entries = (result.items || []).map(make);
        sync();
        draw();
        detail("Deduplication result", {
          duplicates: result.duplicates || [],
          errors: result.errors || [],
        });
      }),
    ),
    progress,
    rows,
    entryPager,
    editor,
  );
  const importButton = button(
    "Confirm import",
    async () => {
      ensure();
      const snapshot = revision,
        submitted = [...entries],
        payload = structuredClone(entries.map((x) => x.item)),
        policy = conflict.input.value;
      formDialog(
        "Confirm service import",
        [
          el(
            "p",
            {},
            "Importing " +
              entries.length +
              " services, of which " +
              entries.filter((x) => x.status !== "Diagnosed").length +
              " did not pass diagnosis. Conflict policy: " +
              conflict.input.selectedOptions[0].textContent,
          ),
        ],
        async () => {
          ensure();
          if (snapshot !== revision)
            throw new Error(
              "Configuration changed; please close the confirmation window and review again",
            );
          const result = await api("/mcps/import", {
            method: "POST",
            body: { data: payload, conflict: policy },
            signal: abort.signal,
          });
          if (closed) return;
          if (result.errors?.length) {
            if (isCurrent(snapshot)) {
              const successful = new Set(
                (result.results || [])
                  .filter((x) => ["imported", "skipped"].includes(x.status))
                  .map((x) => x.name),
              );
              const failed = new Set(result.errors.map((x) => x.name));
              const globalError = result.errors.some((x) => !x.name);
              entries = submitted.filter(
                (x) =>
                  globalError ||
                  failed.has(x.item.name) ||
                  !successful.has(x.item.name),
              );
              for (const entry of entries) {
                entry.status = "Import failed";
                entry.error =
                  result.errors
                    .filter((x) => !x.name || x.name === entry.item.name)
                    .map((x) => x.error)
                    .join("; ") ||
                  "Import not completed; please check the configuration and retry";
              }
              revision++;
              sync();
              draw();
              showError(result.errors);
            }
            showImportResult("Partial import result", result);
            refresh();
            return;
          }
          d.close();
          showImportResult("Import result", result);
          refresh();
        },
        { saveLabel: "Run import" },
      );
    },
    "primary",
  );
  const finalPanel = el(
    "section",
    { class: "stack" },
    el("h3", {}, "3. Import services"),
    conflict.node,
    importButton,
  );
  const steps = el(
    "nav",
    { class: "tabs import-steps", "aria-label": "Import steps" },
    button("1 Get configuration", () =>
      sourcePanel.scrollIntoView({ block: "start" }),
    ),
    button("2 Edit and diagnose", () =>
      listPanel.scrollIntoView({ block: "start" }),
    ),
    button("3 Confirm import", () =>
      finalPanel.scrollIntoView({ block: "start" }),
    ),
  );
  const body = el(
    "div",
    { class: "stack" },
    steps,
    el(
      "p",
      { class: "notice" },
      "Parse and review the configuration first, then diagnose tools as needed. Diagnosis connects to the services for real but does not save the configuration; the service list is only written after final confirmation.",
    ),
    sourcePanel,
    errors,
    listPanel,
    finalPanel,
  );
  const d = dialog("Import MCP configuration", body);
  d.classList.add("import-dialog");
  d.addEventListener("close", () => {
    closed = true;
    abort.abort();
  });
  sync();
  draw();
}
