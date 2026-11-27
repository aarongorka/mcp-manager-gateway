import { el, api, button, field, check, loading, watchJob } from "./core.js";
import { storageGovernance } from "./storage-governance.js";

const bytes = (value) => {
  const n = Math.max(0, Number(value) || 0);
  return n >= 1024 ** 3
    ? (n / 1024 ** 3).toFixed(2) + " GiB"
    : n >= 1024 ** 2
      ? (n / 1024 ** 2).toFixed(2) + " MiB"
      : n >= 1024
        ? (n / 1024).toFixed(1) + " KiB"
        : n + " B";
};
const outcome = (result) =>
  ({
    completed:
      "Freed " +
      bytes(result.reclaimed_bytes) +
      ". " +
      (result.checkpoint_pending
        ? "The WAL still has active readers; space can be freed again once connections are idle."
        : "Valid data is unchanged."),
    busy: "The database is busy and compaction did not complete; retry when there are fewer calls.",
    insufficient_space:
      "Insufficient free disk space; compaction was skipped. Free up disk space and retry.",
    below_threshold: "Reclaim threshold not reached; no compaction needed.",
    disabled: "Startup auto-reclaim is disabled.",
  })[result?.status] ||
  "The job did not complete; check the background job records and retry.";

export function storageSettings(signal) {
  const root = el(
    "section",
    { class: "card stack" },
    el("h2", {}, "Storage governance"),
    el(
      "p",
      { class: "notice" },
      "Manage capacity, temporary space and memory by storage domain; expired or unreferenced data is reclaimed in batches in the background. Database compaction is configured separately and checked against thresholds at startup.",
    ),
    el(
      "p",
      { class: "muted" },
      "VACUUM runs automatically only when both thresholds are met; manual release ignores the thresholds. Database writes may wait during compaction, so run it during off-peak periods. WAL / SHM files are managed by SQLite; do not delete them manually.",
    ),
  );
  const content = el(
    "div",
    { class: "stack" },
    loading("Reading database space…"),
  );
  root.append(content);
  const renderDatabase = (target, label, item) => {
    if (!item.supported)
      return el(
        "p",
        { class: "notice" },
        item.backend === "mysql"
          ? "The main database uses MySQL, which has no SQLite space reclaim settings; local derived indexes can still be governed independently."
          : "The main database is not file-based SQLite, so no space reclaim settings are available.",
      );
    const group = el(
      "fieldset",
      { class: "stack storage-database", "aria-label": label },
      el("legend", {}, label),
    );
    const enabled = check(
      "Automatically free space at startup based on thresholds",
      item.policy.startup_enabled,
    );
    const mib = field(
      "Minimum free space (MiB)",
      item.policy.min_free_mib,
      "number",
      "Default 32 MiB; this is reclaimable free pages, not the total database size.",
    );
    const percent = field(
      "Minimum free percentage (%)",
      item.policy.min_free_percent,
      "number",
      "Default 20%; compaction runs automatically only when this and the minimum free space are both met.",
    );
    for (const [key, f] of [
      ["mib", mib],
      ["percent", percent],
    ]) {
      f.input.min = 0;
      f.input.step = "any";
      f.input.required = true;
      f.input.setAttribute(
        "aria-label",
        f.node.querySelector(".field-label").textContent,
      );
      const hint = f.node.querySelector("small");
      hint.id = "storage-hint-" + target + "-" + key;
      f.input.setAttribute("aria-describedby", hint.id);
    }
    mib.input.max = 1024 ** 3;
    percent.input.max = 100;
    const stats = el("p", { class: "muted" }),
      status = el("div", {
        class: "storage-status",
        role: "status",
        "aria-live": "polite",
        "aria-atomic": "true",
      }),
      error = el("p", { class: "error", role: "alert", hidden: true });
    const drawStats = (value) => {
      const s = value.stats;
      stats.textContent = s
        ? "Database file " +
          bytes(s.file_bytes) +
          " · WAL " +
          bytes(s.wal_bytes) +
          " · free " +
          bytes(s.free_bytes) +
          " (" +
          s.free_percent.toFixed(2) +
          "%)"
        : value.stats_error || "Space information is currently unavailable";
    };
    drawStats(item);
    if (item.running)
      status.textContent =
        "Space is being freed in the background; refresh the space information shortly.";
    else if (item.last_result) status.textContent = outcome(item.last_result);
    const busy = (value) => {
      group.setAttribute("aria-busy", String(value));
      for (const node of [
        enabled.input,
        mib.input,
        percent.input,
        save,
        compact,
        refresh,
      ])
        node.disabled = value;
    };
    const waiting = (message) => {
      const node = loading(message);
      node.removeAttribute("role");
      node.removeAttribute("aria-live");
      status.replaceChildren(node);
    };
    const perform = async (message, operation) => {
      busy(true);
      error.hidden = true;
      waiting(message);
      try {
        await operation();
      } catch (e) {
        if (e.name !== "AbortError") {
          status.replaceChildren();
          error.textContent = e.message;
          error.hidden = false;
        }
      } finally {
        busy(false);
      }
    };
    const update = async () => {
      const value = await api("/settings/storage", { signal });
      drawStats(value.databases[target]);
      return value.databases[target];
    };
    const save = button("Save reclaim settings", async () => {
      if (!mib.input.reportValidity() || !percent.input.reportValidity())
        return;
      await perform("Saving reclaim settings…", async () => {
        const value = await api("/settings/storage", {
          method: "PATCH",
          body: {
            [target]: {
              startup_enabled: enabled.input.checked,
              min_free_mib: Number(mib.input.value),
              min_free_percent: Number(percent.input.value),
            },
          },
          signal,
        });
        drawStats(value.databases[target]);
        status.textContent =
          "Reclaim settings saved; effective from the next startup.";
      });
    });
    const compact = button("Free database space", () =>
      perform("Submitting space reclaim job…", async () => {
        const job = await api("/settings/storage/" + target + "/vacuum", {
          method: "POST",
          signal,
        });
        waiting("Freeing space in the background…");
        status.append(
          el(
            "small",
            {},
            "Switching pages will not abort compaction. Job ID: " + job.id,
          ),
        );
        const done = await watchJob(job, signal);
        if (!["completed", "completed_with_errors"].includes(done.status))
          throw new Error(
            "The job did not complete; retry during off-peak periods.",
          );
        const result = await api("/jobs/" + job.id + "/results/0", { signal });
        if (!result.ok)
          throw new Error(result.error || "Failed to free space; retry later.");
        status.textContent = outcome(result.result);
        await update();
      }),
    );
    const refresh = button("Refresh space information", () =>
      perform("Reading space information…", async () => {
        const value = await update();
        status.textContent = value.running
          ? "Space is still being freed in the background; refresh again shortly."
          : value.last_result
            ? outcome(value.last_result)
            : "Space information refreshed.";
      }),
    );
    group.append(
      stats,
      enabled.node,
      el("div", { class: "form-grid settings-grid" }, mib.node, percent.node),
      el("div", { class: "actions" }, save, compact, refresh),
      status,
      error,
    );
    return group;
  };
  const load = async () => {
    content.replaceChildren(loading("Reading database space…"));
    try {
      const saved = await api("/settings/storage", { signal });
      content.replaceChildren(
        renderDatabase("main", "Main SQLite", saved.databases.main),
        renderDatabase(
          "derived",
          "Derived index SQLite",
          saved.databases.derived,
        ),
      );
    } catch (e) {
      if (e.name !== "AbortError")
        content.replaceChildren(
          el("p", { class: "error", role: "alert" }, e.message),
          button("Retry", load),
        );
    }
  };
  root.append(storageGovernance(signal));
  load();
  return root;
}
