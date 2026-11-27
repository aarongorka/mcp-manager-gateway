import {
  el,
  button,
  field,
  selectField,
  check,
  download,
  toast,
} from "./core.js";
import {
  DEFAULT_TRANSLATION_CONFIG,
  TRANSLATION_LANGUAGES,
  normalizeTranslationConfig,
  parseList,
  parseTerminology,
  clearTranslationCache,
} from "./translation.js";

const lines = (value) => parseList(value).join("\n");
const terminology = (value) =>
  parseTerminology(value)
    .map((item) => item.source + " = " + item.target)
    .join("\n");

export function translationSettings(config) {
  let current = normalizeTranslationConfig(config);
  const enabled = check("Enable global page translation", current.enabled);
  const local = selectField(
    "Page source language",
    current.local_language,
    TRANSLATION_LANGUAGES,
  );
  const target = selectField(
    "Default target language",
    current.target_language,
    TRANSLATION_LANGUAGES,
  );
  const service = selectField("Translation service channel", current.service, [
    ["client.edge", "client.edge (recommended, no server required)"],
    ["translate.service", "translate.service public service"],
    ["giteeAI", "giteeAI LLM channel"],
    ["custom", "Custom private translate.service"],
  ]);
  const host = field(
    "Private translation service URL",
    current.custom_host,
    "url",
    "Used only by custom private services, for example https://translate.example.com",
  );
  const sse = check(
    "Enable SSE streaming translation (private services only)",
    current.sse_enabled,
  );
  const ignoreClass = field(
    "Ignore class",
    lines(current.ignore.class),
    "textarea",
    "One per line; English commas also work as separators.",
  );
  const ignoreId = field("Ignore id", lines(current.ignore.id), "textarea");
  const ignoreTag = field(
    "Ignore HTML tags",
    lines(current.ignore.tag),
    "textarea",
  );
  const ignoreText = field(
    "Ignore text",
    lines(current.ignore.text),
    "textarea",
  );
  const terms = field(
    "Custom terminology",
    terminology(current.terminology),
    "textarea",
    "One source = target per line.",
  );
  const urlControl = check(
    "Allow URL parameter to control target language",
    current.url_control,
  );
  const urlParameter = field(
    "URL language parameter name",
    current.url_parameter,
    "text",
    "Defaults to language, for example ?language=english",
  );
  const dynamic = check(
    "Watch dynamically rendered content",
    current.dynamic_content,
  );
  const whole = check("Enable whole-page translation", current.whole_page);
  const translateLocal = check(
    "Allow translating text in the local language",
    current.translate_local,
  );
  const queue = check(
    "Enable translation task queueing",
    current.queue_enabled,
  );
  const customBox = el(
    "div",
    { class: "stack translation-custom" },
    host.node,
    sse.node,
    el(
      "p",
      { class: "muted" },
      "SSE only applies to compatible versions of private translate.service. If the current plugin does not support it, requests fall back to normal requests automatically.",
    ),
  );
  const updateVisibility = () => {
    customBox.hidden = service.input.value !== "custom";
    if (customBox.hidden) sse.input.checked = false;
  };
  service.input.addEventListener("change", updateVisibility);
  updateVisibility();

  const value = () =>
    normalizeTranslationConfig({
      enabled: enabled.input.checked,
      local_language: local.input.value,
      target_language: target.input.value,
      service: service.input.value,
      custom_host: host.input.value,
      sse_enabled: sse.input.checked,
      ignore: {
        class: parseList(ignoreClass.input.value),
        id: parseList(ignoreId.input.value),
        tag: parseList(ignoreTag.input.value),
        text: parseList(ignoreText.input.value),
      },
      terminology: parseTerminology(terms.input.value),
      url_control: urlControl.input.checked,
      url_parameter: urlParameter.input.value,
      dynamic_content: dynamic.input.checked,
      whole_page: whole.input.checked,
      translate_local: translateLocal.input.checked,
      queue_enabled: queue.input.checked,
    });

  const setValue = (input) => {
    current = normalizeTranslationConfig(input);
    enabled.input.checked = current.enabled;
    local.input.value = current.local_language;
    target.input.value = current.target_language;
    service.input.value = current.service;
    host.input.value = current.custom_host;
    sse.input.checked = current.sse_enabled;
    ignoreClass.input.value = lines(current.ignore.class);
    ignoreId.input.value = lines(current.ignore.id);
    ignoreTag.input.value = lines(current.ignore.tag);
    ignoreText.input.value = lines(current.ignore.text);
    terms.input.value = terminology(current.terminology);
    urlControl.input.checked = current.url_control;
    urlParameter.input.value = current.url_parameter;
    dynamic.input.checked = current.dynamic_content;
    whole.input.checked = current.whole_page;
    translateLocal.input.checked = current.translate_local;
    queue.input.checked = current.queue_enabled;
    updateVisibility();
  };

  const upload = el("input", {
    type: "file",
    accept: "application/json,.json",
    hidden: true,
    "aria-label": "Import translation configuration file",
  });
  upload.addEventListener("change", async () => {
    const file = upload.files?.[0];
    if (!file) return;
    try {
      setValue(JSON.parse(await file.text()));
      toast(
        "Translation configuration loaded. Save for it to take effect.",
        "success",
      );
    } catch (error) {
      toast(
        "Unable to import translation configuration: " + error.message,
        "fail",
      );
    } finally {
      upload.value = "";
    }
  });
  const actions = el(
    "div",
    { class: "actions" },
    button("Export translation configuration", () =>
      download("mcp-manager-translation.json", value()),
    ),
    button("Import translation configuration", () => upload.click()),
    button("Clear translation cache", async () => {
      const count = await clearTranslationCache();
      toast("Cleared " + count + " translation cache entries", "success");
    }),
    button(
      "Reset translation settings",
      () => {
        setValue(DEFAULT_TRANSLATION_CONFIG);
        toast("Defaults restored. Save for them to take effect.", "info");
      },
      "danger",
    ),
    upload,
  );
  const node = el(
    "section",
    { class: "card stack translation-settings" },
    el(
      "div",
      {},
      el("h2", {}, "Translation settings"),
      el(
        "p",
        { class: "notice" },
        "Page translation is provided by translate.js. When enabled, page text is sent to the corresponding translation service for the selected channel.",
      ),
    ),
    enabled.node,
    el(
      "div",
      { class: "form-grid settings-grid" },
      local.node,
      target.node,
      service.node,
    ),
    customBox,
    el(
      "section",
      { class: "stack" },
      el("h3", {}, "Ignore rules"),
      el(
        "div",
        { class: "form-grid settings-grid" },
        ignoreClass.node,
        ignoreId.node,
        ignoreTag.node,
        ignoreText.node,
      ),
    ),
    el(
      "section",
      { class: "stack" },
      el("h3", {}, "Custom terminology"),
      terms.node,
    ),
    el(
      "section",
      { class: "stack" },
      el("h3", {}, "Advanced and performance"),
      el("div", { class: "form-grid settings-grid" }, urlParameter.node),
      urlControl.node,
      dynamic.node,
      whole.node,
      translateLocal.node,
      queue.node,
    ),
    actions,
  );
  return { node, value, setValue };
}
