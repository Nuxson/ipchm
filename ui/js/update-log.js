import {
  UPDATE_LOG_KEY,
  LAST_VERSION_KEY,
  UPDATE_LOG_LIMIT,
  esc,
} from "./core.js";
import { markdownToHtml } from "./markdown.js";
import { formatLogTime } from "./format.js";
import { state } from "./state.js";

  function loadUpdateLog() {
    try {
      const raw = localStorage.getItem(UPDATE_LOG_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        return parsed
          .filter((entry) => entry && typeof entry.text === "string")
          .map((entry) => ({
            at: Number(entry.at) || Date.now(),
            level: String(entry.level || "info"),
            text: entry.text,
          }))
          .slice(-UPDATE_LOG_LIMIT);
      }
    } catch {
      // Повреждённый журнал игнорируем.
    }
    return [];
  }

  function saveUpdateLog() {
    try {
      localStorage.setItem(UPDATE_LOG_KEY, JSON.stringify(state.updateLog.slice(-UPDATE_LOG_LIMIT)));
    } catch {
      // Журнал не критичен для работы приложения.
    }
  }

  function updateLogHtml() {
    const entries = Array.isArray(state.updateLog) ? state.updateLog : [];
    if (!entries.length) {
      return '<div class="update-log-empty">Событий обновления пока нет.</div>';
    }
    return entries
      .map(
        (entry) =>
          `<div class="update-log-item ${esc(entry.level || "info")}"><span class="update-log-time">${esc(formatLogTime(entry.at))}</span><div class="update-log-text markdown-body">${markdownToHtml(entry.text)}</div></div>`
      )
      .join("");
  }

  function updateUpdateLogDom() {
    const log = document.getElementById("update-log");
    const clear = document.querySelector('[data-action="clear-update-log"]');
    if (clear) clear.disabled = !(Array.isArray(state.updateLog) && state.updateLog.length);
    if (!log) return;
    log.innerHTML = updateLogHtml();
    log.scrollTop = log.scrollHeight;
  }

  function appendUpdateLog(level, text) {
    const message = String(text || "").trim();
    if (!message) return;
    const entries = Array.isArray(state.updateLog) ? state.updateLog : [];
    entries.push({ at: Date.now(), level, text: message });
    state.updateLog = entries.slice(-UPDATE_LOG_LIMIT);
    saveUpdateLog();
    updateUpdateLogDom();
  }

  function recordVersionChange() {
    try {
      const previous = localStorage.getItem(LAST_VERSION_KEY);
      if (!previous) {
        appendUpdateLog("info", `Журнал обновлений запущен: текущая версия ${state.version}.`);
      } else if (previous !== state.version) {
        appendUpdateLog("success", `Приложение обновлено: версия ${previous} → ${state.version}.`);
      }
      if (previous !== state.version) {
        localStorage.setItem(LAST_VERSION_KEY, state.version);
      }
    } catch {
      // Хранилище WebView может быть недоступно — не мешаем запуску.
    }
  }

export {
  loadUpdateLog,
  saveUpdateLog,
  updateLogHtml,
  updateUpdateLogDom,
  appendUpdateLog,
  recordVersionChange,
};
