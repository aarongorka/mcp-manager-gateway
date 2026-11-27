import { el, api, button, field, loading, watchJob } from "./core.js";

const MIB = 1024 ** 2;
const bytes = (n) => {
  n = Math.max(0, Number(n) || 0);
  return n >= 1024 ** 3
    ? (n / 1024 ** 3).toFixed(2) + " GiB"
    : n >= MIB
      ? (n / MIB).toFixed(2) + " MiB"
      : n >= 1024
        ? (n / 1024).toFixed(1) + " KiB"
        : n + " B";
};
const fields = [
  [
    "cache_cas_bytes",
    "Cache body capacity (MiB)",
    MIB,
    "New cache writes pause once the limit is reached; the current catalogue stays available.",
  ],
  [
    "durable_cas_bytes",
    "Durable result capacity (MiB)",
    MIB,
    "0 means no extra limit; valid results are deleted only by retention policy or manual action.",
  ],
  [
    "catalog_sql_bytes",
    "Catalogue index capacity (MiB)",
    MIB,
    "Limits new catalogue indexes; the current version stays available.",
  ],
  [
    "retiring_sql_bytes",
    "Retiring index capacity (MiB)",
    MIB,
    "Old indexes are reclaimed first when the budget is reached, and new rebuilds pause.",
  ],
  [
    "staging_bytes",
    "Total staging write capacity (MiB)",
    MIB,
    "Shared by all workers; reserved by actual bytes written.",
  ],
  [
    "staging_slots",
    "Staging write concurrency",
    1,
    "Write slots shared by all workers.",
  ],
  [
    "durable_reserve_bytes",
    "Durable write reserve capacity (MiB)",
    MIB,
    "Included in the total staging budget; cache cannot use it.",
  ],
  [
    "durable_reserve_slots",
    "Durable write reserve slots",
    1,
    "Included in the total staging concurrency; cache cannot use them.",
  ],
  [
    "min_free_bytes",
    "Minimum free disk space (MiB)",
    MIB,
    "Protected together with the free percentage; new body writes pause when insufficient.",
  ],
  [
    "min_free_percent",
    "Minimum free disk percentage (%)",
    1,
    "Checked before writing to avoid filling the disk.",
  ],
  [
    "wal_warn_bytes",
    "WAL warning threshold (MiB)",
    MIB,
    "Flags long transactions or maintenance pressure.",
  ],
  [
    "wal_stop_bytes",
    "WAL rebuild pause threshold (MiB)",
    MIB,
    "Pauses new rebuildable data until a normal checkpoint completes.",
  ],
  [
    "query_cache_bytes",
    "Query cache capacity (MiB)",
    MIB,
    "The query cache is rebuildable and does not affect identities, configuration or durable results.",
  ],
  [
    "query_cache_rows",
    "Query cache entries",
    1,
    "Limits the number of entries per query cache type.",
  ],
  [
    "query_cache_ttl_seconds",
    "Query cache lifetime (seconds)",
    1,
    "Vector query caches can be purged automatically once expired.",
  ],
  [
    "snapshot_memory_bytes",
    "Catalogue memory budget (MiB)",
    MIB,
    "0 disables the memory cache; queries are still subject to live authorisation checks.",
  ],
  [
    "artifact_memory_bytes",
    "Body memory budget (MiB)",
    MIB,
    "0 disables the body memory cache.",
  ],
  [
    "gc_cycle_milliseconds",
    "Background cleanup time per cycle (ms)",
    1,
    "Cleans in small batches and yields execution time.",
  ],
  [
    "gc_row_budget",
    "Cleanup row limit per cycle",
    1,
    "Caps the work per cycle so cleanup does not hold resources for long.",
  ],
  [
    "gc_interval_seconds",
    "Idle cleanup interval (seconds)",
    1,
    "Data awaiting reclaim is processed in batches more frequently.",
  ],
  [
    "legacy_call_tombstones",
    "Legacy call deletion guard entries",
    1,
    "Used by legacy call IDs only; at the limit, restart all workers to safely reclaim old callbacks, or explicitly raise the budget.",
  ],
];
const domains = {
  main: "Main database",
  indexes: "Derived indexes",
  cache_objects: "Cache bodies",
  durable_objects: "Durable bodies",
  calls: "Call logs",
  audit: "Audit logs",
  call_payloads: "Call details",
  call_deletions: "Log deletion records",
  call_sources_metadata: "Log source metadata",
  manifests: "Catalogue versions",
  temporary: "Temporary files",
  backups: "Migration backups",
  legacy_objects: "Legacy bodies",
  legacy_cache: "Legacy cache",
  legacy_jobs: "Legacy jobs",
  configuration: "Configuration",
  other_logs: "Other logs",
  other: "Other managed files",
};

export function storageGovernance(signal) {
  const root = el(
    "fieldset",
    {
      class: "stack storage-governance",
      "aria-label": "Capacity and cleanup policy",
    },
    el("legend", {}, "Capacity and cleanup policy"),
  );
  const content = el(
    "div",
    { class: "stack" },
    loading("Loading storage governance information…"),
  );
  root.append(content);
  const load = async () => {
    try {
      const saved = await api("/settings/storage/governance", { signal });
      const retention = el(
        "p",
        { class: "notice" },
        "Call logs: " +
          (saved.retention.calls.permanent
            ? "kept permanently (0)"
            : saved.retention.calls.days + " days") +
          "; audit logs: " +
          (saved.retention.audit.permanent
            ? "kept permanently (0)"
            : saved.retention.audit.days + " days") +
          ". Retention days can be changed in System settings; records past the retention period are deleted automatically.",
      );
      const status = el("p", { role: "status", "aria-live": "polite" }),
        error = el("p", { class: "error", role: "alert", hidden: true });
      const info = el("div", { class: "stack" }),
        draw = (value) => {
          info.replaceChildren(
            el(
              "p",
              { class: "muted" },
              value.files.complete
                ? "File statistics are complete."
                : "File statistics are being scanned in batches; current progress is shown below.",
            ),
            el(
              "p",
              {},
              "Staging writes: " +
                value.staging.slots +
                " · " +
                bytes(value.staging.bytes) +
                "; catalogue memory: " +
                bytes(value.memory.directory_bytes) +
                "; body memory: " +
                bytes(value.memory.artifact_bytes),
            ),
          );
          const table = el(
            "table",
            {},
            el(
              "thead",
              {},
              el(
                "tr",
                {},
                el("th", {}, "Storage domain"),
                el("th", {}, "Files"),
                el("th", {}, "Usage"),
              ),
            ),
          );
          const body = el("tbody", {});
          for (const [key, item] of Object.entries(value.files.domains))
            body.append(
              el(
                "tr",
                {},
                el("td", {}, domains[key] || "Other managed files"),
                el("td", {}, String(item.files)),
                el("td", {}, bytes(item.bytes)),
              ),
            );
          table.append(body);
          info.append(el("div", { class: "table-scroll" }, table));
        };
      draw(saved);
      const controls = new Map(),
        grid = el("div", { class: "form-grid settings-grid" });
      for (const [key, label, unit, hint] of fields) {
        const f = field(label, saved.policy[key] / unit, "number", hint);
        f.input.min = 0;
        f.input.step = unit === 1 ? "1" : "any";
        f.input.required = true;
        f.input.setAttribute("aria-label", label);
        controls.set(key, [f.input, unit]);
        grid.append(f.node);
      }
      const details = el(
        "details",
        {},
        el(
          "summary",
          {},
          "Adjust capacity, memory and background cleanup budgets",
        ),
        grid,
      );
      const buttons = [];
      const perform = async (task) => {
        root.setAttribute("aria-busy", "true");
        error.hidden = true;
        for (const b of buttons) b.disabled = true;
        for (const [input] of controls.values()) input.disabled = true;
        try {
          await task();
        } catch (e) {
          if (e.name !== "AbortError") {
            error.textContent = e.message;
            error.hidden = false;
            status.textContent = "Operation incomplete.";
          }
        } finally {
          root.setAttribute("aria-busy", "false");
          for (const b of buttons) b.disabled = false;
          for (const [input] of controls.values()) input.disabled = false;
        }
      };
      const save = button("Save governance policy", () => {
        for (const [input] of controls.values())
          if (!input.reportValidity()) return;
        return perform(async () => {
          const body = {};
          for (const [key, [input, unit]] of controls)
            body[key] =
              key === "min_free_percent"
                ? Number(input.value)
                : Math.round(Number(input.value) * unit);
          const value = await api("/settings/storage/governance", {
            method: "PATCH",
            body,
            signal,
          });
          draw(value);
          status.textContent = "Governance policy saved and in effect.";
        });
      });
      const collect = button("Reclaim stale data", () =>
        perform(async () => {
          status.textContent = "Reclaiming in batches in the background…";
          const job = await api("/settings/storage/governance/collect", {
            method: "POST",
            signal,
          });
          const done = await watchJob(job, signal);
          if (done.status !== "completed")
            throw new Error("Reclaim job incomplete; check the job records.");
          const result = await api("/jobs/" + job.id + "/results/0", {
            signal,
          });
          if (!result.ok) throw new Error(result.error || "Reclaim failed.");
          status.textContent =
            result.result.status === "another_worker"
              ? "Another worker is running a reclaim."
              : "Reclaimed " +
                result.result.deleted +
                " stale record(s) this cycle; any remainder continues in the background.";
          draw(await api("/settings/storage/governance", { signal }));
        }),
      );
      const clear = button("Clear query cache", () => {
        if (
          !confirm(
            "Clear the rebuildable query cache? The current catalogue and durable results will be kept.",
          )
        )
          return;
        return perform(async () => {
          const job = await api(
            "/settings/storage/governance/query-cache/clear",
            { method: "POST", signal },
          );
          const done = await watchJob(job, signal);
          if (done.status !== "completed")
            throw new Error("Cleanup incomplete; check the job records.");
          status.textContent =
            "Query cache cleared; unreferenced bodies will be reclaimed in the background.";
          draw(await api("/settings/storage/governance", { signal }));
        });
      });
      const backupPanel = el("div", { class: "stack" });
      const backup = (
        await api("/settings/storage/governance/backup", { signal })
      ).backup;
      if (backup?.exists) {
        const remove = button("Delete migration backup", () => {
          if (
            !confirm(
              "Permanently delete migration backup " +
                backup.id +
                "? Complete upgrade acceptance and save any required recovery copy elsewhere first.",
            )
          )
            return;
          return perform(async () => {
            const job = await api(
              "/settings/storage/governance/backup/" + backup.id + "/delete",
              { method: "POST", body: { confirm: backup.id }, signal },
            );
            const done = await watchJob(job, signal);
            if (done.status !== "completed")
              throw new Error(
                "Backup cleanup incomplete; check the job records.",
              );
            backupPanel.replaceChildren(
              el(
                "p",
                { class: "muted" },
                "This migration backup has been deleted.",
              ),
            );
            status.textContent = "Migration backup deleted.";
            draw(await api("/settings/storage/governance", { signal }));
          });
        });
        remove.disabled = !backup.ready;
        buttons.push(remove);
        backupPanel.append(
          el(
            "p",
            { class: "notice" },
            backup.ready
              ? "The migration backup is kept for recovery; once accepted and any necessary copy is saved elsewhere, it can be deleted separately."
              : "Migration is not yet complete; the backup is protected.",
          ),
          remove,
        );
      }
      const refresh = button("Refresh governance information", () =>
        perform(async () => {
          draw(await api("/settings/storage/governance", { signal }));
          status.textContent = "Governance information refreshed.";
        }),
      );
      buttons.push(save, collect, clear, refresh);
      content.replaceChildren(
        retention,
        info,
        details,
        el("div", { class: "actions" }, save, collect, clear, refresh),
        backupPanel,
        el(
          "p",
          { class: "muted" },
          "Reclaiming handles expired or unreferenced data. Permanent logs can be deleted explicitly by condition on the Call logs or Audit logs pages.",
        ),
        status,
        error,
      );
    } catch (e) {
      if (e.name !== "AbortError")
        content.replaceChildren(
          el("p", { class: "error", role: "alert" }, e.message),
          button("Retry", load),
        );
    }
  };
  load();
  return root;
}
