(() => {
  "use strict";

  const DEFAULT_HOTKEY = "Ctrl+Alt+Space";
  const UPDATE_LOG_KEY = "ipchm.updateLog.v1";
  const LAST_VERSION_KEY = "ipchm.lastVersion";
  const UPDATE_LOG_LIMIT = 80;

  const tauri = window.__TAURI__;
  if (!tauri || !tauri.core || !tauri.event) {
    document.getElementById("view-root").innerHTML =
      '<div class="loading-state"><div class="empty-state-card"><h3>Интерфейс доступен только внутри приложения</h3><p>Запустите IPCHM через Tauri (например, командой <b>cargo run --manifest-path src-tauri/Cargo.toml</b>).</p></div></div>';
    return;
  }

  const invoke = (cmd, args) => tauri.core.invoke(cmd, args);
  const listen = (event, handler) => tauri.event.listen(event, handler);

  function isBackendNotReadyError(error) {
    return /state not managed|not managed/i.test(normalizeError(error));
  }

  async function invokeWhenReady(cmd, args) {
    let lastError = null;
    for (let attempt = 0; attempt < 25; attempt++) {
      try {
        return await invoke(cmd, args);
      } catch (error) {
        lastError = error;
        if (!isBackendNotReadyError(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    throw lastError;
  }

  // ---------------------------------------------------------------------------
  // Иконки (контурные, в стиле Fluent / Windows 11)
  // ---------------------------------------------------------------------------

  const PATHS = {
    wifi: '<path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><circle cx="12" cy="20" r="1" fill="currentColor" stroke="none"/>',
    adapter:
      '<rect x="2.5" y="13.5" width="19" height="7.5" rx="2"/><path d="M6.5 17.3h.01M10.2 17.3h.01"/><path d="M12 13.5V8.5"/><path d="M7.5 8.5h9"/><path d="M12 8.5V5"/><path d="M9 5h6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
    trash: '<path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l.8 12.2a1.8 1.8 0 0 0 1.8 1.7h5.8a1.8 1.8 0 0 0 1.8-1.7L17.5 7"/><path d="M10 11v6M14 11v6"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8.2 12.3 2.6 2.6 5-5.4"/>',
    circleAlert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.2"/><path d="M12 16.4h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.8h.01"/>',
    x: '<path d="m6 6 12 12M18 6 6 18"/>',
    chevronRight: '<path d="m9 5 7 7-7 7"/>',
    chevronDown: '<path d="m5 9 7 7 7-7"/>',
    keyboard:
      '<rect x="2.5" y="5.5" width="19" height="13" rx="2.2"/><path d="M6.5 9.5h.01M10.2 9.5h.01M13.9 9.5h.01M17.6 9.5h.01M6.5 12.8h.01M10.2 12.8h.01M13.9 12.8h.01M17.6 12.8h.01"/><path d="M8 15.8h8"/>',
    bolt: '<path d="M13.2 2.2 4.4 13.1c-.4.5 0 1.3.7 1.3h5.3l-1.2 7.2c-.1.8.9 1.2 1.4.6l8.9-11.1c.4-.5 0-1.3-.7-1.3h-5.3l1.1-7c.1-.8-.9-1.2-1.4-.6Z" fill="currentColor" stroke="none"/>',
    shield:
      '<path d="M12 3 5 6v5c0 4.4 2.8 8.2 7 10 4.2-1.8 7-5.6 7-10V6l-7-3Z"/><path d="m9.2 12 2 2 3.8-4"/>',
    window:
      '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/><path d="M6.5 6.5h.01M9 6.5h.01"/>',
    power: '<path d="M12 3v9"/><path d="M6.4 6.4a8 8 0 1 0 11.2 0"/>',
    sparkles:
      '<path d="m11 3 1.7 4.4L17 9l-4.3 1.6L11 15l-1.7-4.4L5 9l4.3-1.6L11 3Z"/><path d="m18.5 14 .9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9.9-2.4Z"/>',
    target:
      '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    globe:
      '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3Z"/>',
    enter: '<path d="M20 5v6a2 2 0 0 1-2 2H5"/><path d="m9 9-4 4 4 4"/>',
    arrowUp: '<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>',
    arrowDown: '<path d="M12 5v14"/><path d="m6 13 6 6 6-6"/>',
    save: '<path d="M5 3h11l3 3v15H5V3Z"/><path d="M8 3v6h8V3"/><rect x="8" y="13" width="8" height="5" rx="1"/>',
    download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  };

  function icon(name, cls = "") {
    return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || ""}</svg>`;
  }

  const BRAND_GLYPH =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 12V6.2"/><path d="M12 12 6.6 16.5"/><path d="m12 12 5.4 4.5"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><circle cx="12" cy="5.4" r="1.7" fill="currentColor" stroke="none"/><circle cx="6.2" cy="17" r="1.7" fill="currentColor" stroke="none"/><circle cx="17.8" cy="17" r="1.7" fill="currentColor" stroke="none"/></svg>';

  // ---------------------------------------------------------------------------
  // Утилиты
  // ---------------------------------------------------------------------------

  const ESCAPE_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);

  function setHtmlIfChanged(element, html) {
    if (!element || element.__ipchmHtml === html) return false;
    if (element.innerHTML === html) {
      element.__ipchmHtml = html;
      return false;
    }
    element.__ipchmHtml = html;
    element.innerHTML = html;
    return true;
  }

  function safeMarkdownUrl(value) {
    const url = String(value || "")
      .trim()
      .replace(/^<|>$/g, "");
    if (/^(https?:\/\/|mailto:)/i.test(url)) return url;
    return "";
  }

  function markdownInline(raw) {
    const tokens = [];
    const put = (html) => {
      const key = `\u0000${tokens.length}\u0000`;
      tokens.push(html);
      return key;
    };
    let text = String(raw ?? "").replace(/\u0000/g, "");
    text = text.replace(/`([^`\n]+)`/g, (_, code) => put(`<code>${esc(code)}</code>`));
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
      const safe = safeMarkdownUrl(url);
      if (!safe) return match;
      return put(
        `<a href="${esc(safe)}" target="_blank" rel="noopener noreferrer">${markdownInline(label)}</a>`
      );
    });
    text = esc(text);
    text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    text = text.replace(/__([^_\n]+)__/g, "<strong>$1</strong>");
    text = text.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
    text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    text = text.replace(/(^|[^_\w])_([^_\n]+)_(?=[^\w]|$)/g, "$1<em>$2</em>");
    let guard = 0;
    while (text.includes("\u0000") && guard < 10) {
      let changed = false;
      text = text.replace(/\u0000(\d+)\u0000/g, (_, index) => {
        changed = true;
        return tokens[Number(index)] ?? "";
      });
      if (!changed) break;
      guard += 1;
    }
    return text;
  }

  function splitMarkdownTableRow(line) {
    let trimmed = String(line || "").trim();
    if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
    if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
    return trimmed.split("|").map((cell) => cell.trim());
  }

  function markdownToHtml(raw) {
    const source = String(raw ?? "").replace(/\r\n?/g, "\n").trim();
    if (!source) return "";
    const lines = source.split("\n");
    const html = [];
    const tableSeparator =
      /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/;
    const isBlockStart = (line) =>
      /^\s*```/.test(line) ||
      /^\s*#{1,6}\s+/.test(line) ||
      /^\s*>\s?/.test(line) ||
      /^\s*[-*+]\s+/.test(line) ||
      /^\s*\d+[.)]\s+/.test(line) ||
      /^\s*([-*_])(\s*\1){2,}\s*$/.test(line);
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        i += 1;
        continue;
      }

      if (/^\s*```/.test(line)) {
        const code = [];
        i += 1;
        while (i < lines.length && !/^\s*```/.test(lines[i])) {
          code.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1;
        html.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`);
        continue;
      }

      const heading = /^\s*(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (heading) {
        const level = heading[1].length;
        html.push(`<h${level}>${markdownInline(heading[2])}</h${level}>`);
        i += 1;
        continue;
      }

      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
        html.push("<hr />");
        i += 1;
        continue;
      }

      if (i + 1 < lines.length && line.includes("|") && tableSeparator.test(lines[i + 1])) {
        const header = splitMarkdownTableRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
          rows.push(splitMarkdownTableRow(lines[i]));
          i += 1;
        }
        const headHtml = header.map((cell) => `<th>${markdownInline(cell)}</th>`).join("");
        const bodyHtml = rows
          .map(
            (row) =>
              `<tr>${header
                .map((_, index) => `<td>${markdownInline(row[index] || "")}</td>`)
                .join("")}</tr>`
          )
          .join("");
        html.push(
          `<table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`
        );
        continue;
      }

      if (/^\s*>\s?/.test(line)) {
        const quote = [];
        while (i < lines.length) {
          const match = /^\s*>\s?(.*)$/.exec(lines[i]);
          if (!match) break;
          quote.push(match[1]);
          i += 1;
        }
        html.push(`<blockquote>${markdownToHtml(quote.join("\n"))}</blockquote>`);
        continue;
      }

      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length) {
          const match = /^\s*[-*+]\s+(.+)$/.exec(lines[i]);
          if (!match) break;
          items.push(`<li>${markdownInline(match[1])}</li>`);
          i += 1;
        }
        html.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items = [];
        while (i < lines.length) {
          const match = /^\s*\d+[.)]\s+(.+)$/.exec(lines[i]);
          if (!match) break;
          items.push(`<li>${markdownInline(match[1])}</li>`);
          i += 1;
        }
        html.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      const paragraph = [];
      while (i < lines.length) {
        const current = lines[i];
        if (!current.trim() || isBlockStart(current)) break;
        if (
          i + 1 < lines.length &&
          current.includes("|") &&
          tableSeparator.test(lines[i + 1])
        ) {
          break;
        }
        paragraph.push(current);
        i += 1;
      }
      if (paragraph.length) {
        html.push(`<p>${paragraph.map(markdownInline).join("<br />")}</p>`);
      } else {
        html.push(`<p>${markdownInline(line)}</p>`);
        i += 1;
      }
    }

    return html.join("");
  }

  function normalizeError(error) {
    if (typeof error === "string") return error;
    if (error && typeof error.message === "string") return error.message;
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }

  function formatLogTime(ms) {
    if (!ms) return "—";
    try {
      return new Date(ms).toLocaleString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch {
      return "—";
    }
  }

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

  // ---------------------------------------------------------------------------
  // Этапы применения профиля
  // ---------------------------------------------------------------------------

  const APPLY_STAGE_LABELS = {
    preparing: "Проверка профиля",
    uac: "Права администратора",
    applying: "Применение параметров",
    verifying: "Проверка параметров и подключения",
    rollback: "Откат изменений",
    done: "Готово",
  };

  let applyProgressClearTimer = null;
  let applyProgressElapsedTimer = null;

  function clearApplyProgressTimer() {
    if (applyProgressClearTimer) {
      clearTimeout(applyProgressClearTimer);
      applyProgressClearTimer = null;
    }
  }

  function formatElapsed(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    if (total < 60) return `${total} с`;
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    return rest ? `${minutes} мин ${rest} с` : `${minutes} мин`;
  }

  function applyProgressElapsedText(progress) {
    if (!progress || progress.status !== "running" || !progress.startedAt) return "";
    const seconds = (Date.now() - progress.startedAt) / 1000;
    const prefix =
      progress.stage === "uac" ? "Ожидание подтверждения UAC" : "Выполняется в фоне";
    return `${prefix} · ${formatElapsed(seconds)}`;
  }

  function updateApplyProgressElapsed() {
    const progress = state.applyProgress;
    const el = document.querySelector("#apply-progress .apply-progress-elapsed");
    if (!el) return;
    const text = applyProgressElapsedText(progress);
    if (el.textContent !== text) el.textContent = text;
    el.hidden = !text;
  }

  function syncApplyProgressElapsedTimer(progress) {
    const running = Boolean(progress && progress.status === "running");
    if (running && !applyProgressElapsedTimer) {
      applyProgressElapsedTimer = setInterval(updateApplyProgressElapsed, 1000);
    } else if (!running && applyProgressElapsedTimer) {
      clearInterval(applyProgressElapsedTimer);
      applyProgressElapsedTimer = null;
    }
  }

  function resetApplyProgress(profileId, profileName, external = false) {
    clearApplyProgressTimer();
    state.applyProgress = {
      profileId: profileId || "",
      profileName: profileName || "",
      stage: "preparing",
      message: "Подготовка к применению профиля…",
      status: "running",
      steps: [],
      startedAt: Date.now(),
      external: Boolean(external),
    };
  }

  function scheduleApplyProgressClear() {
    clearApplyProgressTimer();
    applyProgressClearTimer = setTimeout(() => {
      applyProgressClearTimer = null;
      if (state.applyProgress && state.applyProgress.status === "done") {
        state.applyProgress = null;
        updateApplyProgressDom();
      }
    }, 5000);
  }

  function recordApplyProgress(payload) {
    const data = payload || {};
    const profileId =
      data.profileId || (state.applyProgress && state.applyProgress.profileId) || state.applyingId || "";
    const profileName =
      data.profileName || (state.applyProgress && state.applyProgress.profileName) || "";
    const stage = data.stage || "applying";
    const message = String(data.message || "").trim();
    let progress = state.applyProgress;

    if (progress && progress.profileId !== profileId) {
      progress = null;
    }

    if (!progress) {
      const external = !state.applying;
      clearApplyProgressTimer();
      progress = {
        profileId,
        profileName,
        stage,
        message: message || "Применение профиля…",
        status: "running",
        steps: [],
        startedAt: Date.now(),
        external,
      };
      state.applyProgress = progress;
    } else if (progress.status !== "running") {
      if (stage === "done" || stage === "error") {
        if (message) progress.message = message;
        if (profileName) progress.profileName = profileName;
        return progress;
      }
      clearApplyProgressTimer();
      progress = {
        profileId,
        profileName: profileName || progress.profileName,
        stage,
        message: message || "Применение профиля…",
        status: "running",
        steps: [],
        startedAt: Date.now(),
        external: !state.applying,
      };
      state.applyProgress = progress;
    }

    if (profileName) progress.profileName = profileName;
    if (message) progress.message = message;
    progress.stage = stage;

    if (stage === "done") {
      progress.status = "done";
      progress.steps.forEach((step) => {
        if (step.status === "running" || step.status === "warn") step.status = "done";
      });
      if (!message) progress.message = "Профиль применён и проверен";
    } else if (stage === "error") {
      progress.status = "error";
      progress.steps.forEach((step) => {
        if (step.status === "running" || step.status === "warn") step.status = "error";
      });
      if (!message) progress.message = "Не удалось применить профиль";
    } else {
      progress.status = "running";
      const last = progress.steps[progress.steps.length - 1];
      if (last && last.stage === stage) {
        last.message = message || last.message;
        last.count = (last.count || 1) + 1;
      } else {
        progress.steps.forEach((step) => {
          if (step.status === "running") {
            step.status = stage === "rollback" ? "error" : "done";
          }
        });
        progress.steps.push({
          stage,
          label: APPLY_STAGE_LABELS[stage] || "Применение профиля",
          message: message || "",
          status: stage === "rollback" ? "warn" : "running",
          count: 1,
        });
      }
    }

    return progress;
  }

  function finishApplyProgress(profileId, profileName, ok, message) {
    const stage = ok ? "done" : "error";
    let progress = state.applyProgress;
    const matches = progress && progress.profileId === profileId;
    if (!matches) {
      resetApplyProgress(profileId, profileName, false);
      progress = state.applyProgress;
    }
    if (progress.status === "running") {
      recordApplyProgress({ profileId, profileName, stage, message });
    } else if (message && (ok ? progress.status === "done" : progress.status === "error")) {
      progress.message = message;
    }
    if (ok) scheduleApplyProgressClear();
  }

  function applyProgressIcon(status) {
    if (status === "done") return icon("checkCircle");
    if (status === "error" || status === "warn") return icon("circleAlert");
    return '<span class="spinner"></span>';
  }

  function applyProgressTitle(progress) {
    return progress.profileName
      ? `Применение профиля «${progress.profileName}»`
      : "Применение профиля";
  }

  function applyProgressCloseHtml() {
    return `<button class="icon-btn apply-progress-close" type="button" data-action="dismiss-apply-progress" title="Скрыть" aria-label="Скрыть">${icon("x")}</button>`;
  }

  function applyProgressStepIcon(status) {
    if (status === "done") return icon("check");
    if (status === "running") return '<span class="spinner"></span>';
    return icon("circleAlert");
  }

  function applyProgressStepLabelHtml(step) {
    const count = step.count > 1 ? `<span class="apply-step-count">×${step.count}</span>` : "";
    return `${esc(step.label || "Применение профиля")}${count}`;
  }

  function applyProgressHtml() {
    const progress = state.applyProgress;
    if (!progress) return "";
    const running = progress.status === "running";
    const cls = progress.status === "error" ? "error" : progress.status === "done" ? "done" : "running";
    const title = esc(applyProgressTitle(progress));
    const closeButton = running ? "" : applyProgressCloseHtml();
    const elapsed = applyProgressElapsedText(progress);
    const stepsHtml = progress.steps.length
      ? `<ol class="apply-steps">${progress.steps
          .map((step) => {
            const detail = step.message ? ` title="${esc(step.message)}"` : "";
            return `<li class="apply-step ${esc(step.status)}"${detail}>
              <span class="apply-step-icon" data-status="${esc(step.status)}">${applyProgressStepIcon(step.status)}</span>
              <span class="apply-step-label">${applyProgressStepLabelHtml(step)}</span>
            </li>`;
          })
          .join("")}</ol>`
      : "";
    return `<div class="apply-progress ${cls}" id="apply-progress" role="status" aria-live="polite">
      <div class="apply-progress-head">
        <span class="apply-progress-icon" data-status="${esc(progress.status)}">${applyProgressIcon(progress.status)}</span>
        <div class="apply-progress-main">
          <div class="apply-progress-title">${title}</div>
          <div class="apply-progress-message">${esc(progress.message || "…")}</div>
          <div class="apply-progress-elapsed" aria-hidden="true"${elapsed ? "" : " hidden"}>${esc(elapsed)}</div>
        </div>
        ${closeButton}
      </div>
      ${stepsHtml}
    </div>`;
  }

  function updateApplyProgressPanel(panel, progress) {
    const running = progress.status === "running";
    const cls = progress.status === "error" ? "error" : progress.status === "done" ? "done" : "running";
    const panelClass = `apply-progress ${cls}`;
    if (panel.className !== panelClass) panel.className = panelClass;

    const titleEl = panel.querySelector(".apply-progress-title");
    const title = applyProgressTitle(progress);
    if (titleEl && titleEl.textContent !== title) titleEl.textContent = title;

    const messageEl = panel.querySelector(".apply-progress-message");
    const message = progress.message || "…";
    if (messageEl && messageEl.textContent !== message) messageEl.textContent = message;

    const elapsedEl = panel.querySelector(".apply-progress-elapsed");
    if (elapsedEl) {
      const elapsed = applyProgressElapsedText(progress);
      if (elapsedEl.textContent !== elapsed) elapsedEl.textContent = elapsed;
      elapsedEl.hidden = !elapsed;
    }

    // Иконку статуса меняем только при смене состояния, чтобы не перезапускать
    // CSS-анимацию спиннера на каждом сообщении о ходе применения.
    const iconEl = panel.querySelector(".apply-progress-icon");
    if (iconEl && iconEl.dataset.status !== progress.status) {
      iconEl.dataset.status = progress.status;
      iconEl.innerHTML = applyProgressIcon(progress.status);
    }

    const head = panel.querySelector(".apply-progress-head");
    const close = panel.querySelector(".apply-progress-close");
    if (running) {
      if (close) close.remove();
    } else if (!close && head) {
      head.insertAdjacentHTML("beforeend", applyProgressCloseHtml());
    }

    const steps = progress.steps;
    let list = panel.querySelector(".apply-steps");
    if (!steps.length) {
      if (list) list.remove();
      return;
    }
    if (!list) {
      list = document.createElement("ol");
      list.className = "apply-steps";
      panel.appendChild(list);
    }
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index];
      let item = list.children[index];
      if (!item) {
        item = document.createElement("li");
        item.innerHTML = `<span class="apply-step-icon"></span><span class="apply-step-label"></span>`;
        list.appendChild(item);
      }
      const itemClass = `apply-step ${step.status}`;
      if (item.className !== itemClass) item.className = itemClass;
      const detail = step.message || "";
      if (detail) {
        if (item.title !== detail) item.title = detail;
      } else if (item.hasAttribute("title")) {
        item.removeAttribute("title");
      }
      const stepIcon = item.querySelector(".apply-step-icon");
      if (stepIcon && stepIcon.dataset.status !== step.status) {
        stepIcon.dataset.status = step.status;
        stepIcon.innerHTML = applyProgressStepIcon(step.status);
      }
      const labelEl = item.querySelector(".apply-step-label");
      if (labelEl) setHtmlIfChanged(labelEl, applyProgressStepLabelHtml(step));
    }
    while (list.children.length > steps.length) {
      list.removeChild(list.lastElementChild);
    }
  }

  function updateApplyProgressDom() {
    const panel = document.getElementById("apply-progress");
    const progress = state.applyProgress;
    syncApplyProgressElapsedTimer(progress);
    if (!progress) {
      if (panel) panel.remove();
      updateEditorMeta();
      return;
    }
    if (panel && panel.parentElement) {
      updateApplyProgressPanel(panel, progress);
      updateEditorMeta();
      return;
    }
    if (state.view === "profiles" && state.draft && !state.loading && !state.fatalError) {
      refreshUI();
    }
  }

  function onApplyProgress(progress) {
    const item = recordApplyProgress(progress || {});
    if (!item) return;
    if (item.external) {
      if (item.status === "running") {
        state.applying = true;
        state.applyingId = item.profileId || state.applyingId;
        // Для внешнего применения (из Spotlight) показываем панель и блокируем редактор.
        if (state.view === "profiles" && state.draft && !document.getElementById("apply-progress")) {
          refreshUI();
        } else {
          updateApplyProgressDom();
        }
        return;
      }
      state.applying = false;
      state.applyingId = null;
      if (item.status === "done") scheduleApplyProgressClear();
      refreshUI();
      return;
    }
    if (item.status === "done") scheduleApplyProgressClear();
    updateApplyProgressDom();
  }

  function hotkeyParts(accel) {
    return String(accel || "")
      .split("+")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const lower = part.toLowerCase();
        if (lower === "ctrl" || lower === "control" || lower === "commandorcontrol") return "Ctrl";
        if (lower === "alt" || lower === "option") return "Alt";
        if (lower === "shift") return "Shift";
        if (lower === "super" || lower === "meta" || lower === "win" || lower === "cmd" || lower === "command") return "Win";
        if (lower === "space") return "Space";
        if (lower === "return") return "Enter";
        if (lower === "escape") return "Esc";
        return part.length === 1 ? part.toUpperCase() : part;
      });
  }

  function prettyHotkey(accel) {
    return hotkeyParts(accel).join(" + ");
  }

  function renderKeys(accel, withPlus = false) {
    const parts = hotkeyParts(accel);
    return parts
      .map((part, index) => {
        const plus = withPlus && index > 0 ? '<span class="plus">+</span>' : "";
        return `${plus}<span class="keycap">${esc(part)}</span>`;
      })
      .join("");
  }

  function statusInfo(status) {
    const raw = String(status || "").trim();
    const lower = raw.toLowerCase();
    let label = raw || "Неизвестно";
    let tone = "off";
    if (lower === "up") {
      label = "Подключён";
      tone = "ok";
    } else if (lower === "disconnected") {
      label = "Отключён";
    } else if (lower === "disabled") {
      label = "Отключён в системе";
    } else if (lower === "not present") {
      label = "Не найден";
    } else if (lower === "lower layer down") {
      label = "Нет линка";
    } else if (lower === "dormant") {
      label = "Ожидание";
    }
    return { label, tone, up: tone === "ok" };
  }

  function formatDate(ms) {
    if (!ms) return "—";
    try {
      return new Date(ms).toLocaleString("ru-RU", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "—";
    }
  }

  // ---------------------------------------------------------------------------
  // Состояние приложения
  // ---------------------------------------------------------------------------

  const state = {
    loading: true,
    fatalError: "",
    view: "profiles",
    profiles: [],
    settings: { hotkey: DEFAULT_HOTKEY },
    elevated: false,
    dataDir: "",
    version: "0.1.0",
    hotkeyWarning: null,

    adapters: [],
    adaptersLoading: true,
    adaptersRefreshing: false,
    adaptersError: "",

    selectedId: null,
    draft: null,
    isNew: false,
    dirty: false,
    errors: {},
    search: "",

    saving: false,
    applying: false,
    applyingId: null,
    recentApply: null,
    pendingSaveKind: null,

    recordingHotkey: false,
    hotkeySaving: false,
    hotkeyError: "",

    applyProgress: null,

    updateChecking: false,
    updateInstalling: false,
    updateInfo: null,
    updateStatus: "",
    updateStatusKind: "",
    updateProgress: { stage: "", downloaded: 0, total: null },
    updateLog: [],
    updateLogStages: {},

    dialog: null,
  };

  function emptyDraft() {
    return {
      id: null,
      name: "",
      adapterId: "",
      adapterName: "",
      ipMode: "dhcp",
      ipAddress: "",
      subnetMask: "",
      gateway: "",
      dnsMode: "auto",
      dnsPrimary: "",
      dnsSecondary: "",
    };
  }

  function draftFromProfile(profile) {
    return {
      id: profile.id,
      name: profile.name || "",
      adapterId: profile.adapterId || "",
      adapterName: profile.adapterName || "",
      ipMode: profile.ipMode === "static" ? "static" : "dhcp",
      ipAddress: profile.ipAddress || "",
      subnetMask: profile.subnetMask || "",
      gateway: profile.gateway || "",
      dnsMode: profile.dnsMode === "manual" ? "manual" : "auto",
      dnsPrimary: profile.dnsPrimary || "",
      dnsSecondary: profile.dnsSecondary || "",
    };
  }

  function draftPayload() {
    const d = state.draft;
    return {
      id: d.id || null,
      name: d.name.trim(),
      adapterId: d.adapterId,
      adapterName: d.adapterName,
      ipMode: d.ipMode,
      ipAddress: d.ipAddress.trim(),
      subnetMask: d.subnetMask.trim(),
      gateway: d.gateway.trim(),
      dnsMode: d.dnsMode,
      dnsPrimary: d.dnsPrimary.trim(),
      dnsSecondary: d.dnsSecondary.trim(),
    };
  }

  function applySnapshot(snapshot, preserveDraft) {
    state.profiles = Array.isArray(snapshot.profiles) ? snapshot.profiles : [];
    state.settings =
      snapshot.settings && snapshot.settings.hotkey
        ? { hotkey: snapshot.settings.hotkey }
        : { hotkey: DEFAULT_HOTKEY };
    state.elevated = Boolean(snapshot.elevated);
    state.dataDir = snapshot.dataDir || "";
    state.version = snapshot.version || "0.1.0";
    state.hotkeyWarning = snapshot.hotkeyWarning || null;

    if (!preserveDraft) {
      if (state.profiles.length) {
        const selected =
          state.profiles.find((profile) => profile.id === state.selectedId) || state.profiles[0];
        state.selectedId = selected.id;
        state.draft = draftFromProfile(selected);
        state.isNew = false;
      } else {
        state.selectedId = null;
        state.draft = null;
        state.isNew = false;
      }
      state.dirty = false;
      state.errors = {};
      return;
    }

    if (state.isNew) return;

    if (state.selectedId) {
      const selected = state.profiles.find((profile) => profile.id === state.selectedId);
      if (selected) {
        if (!state.dirty) state.draft = draftFromProfile(selected);
        return;
      }
    }

    if (!state.draft || !state.dirty) {
      if (state.profiles.length) {
        state.selectedId = state.profiles[0].id;
        state.draft = draftFromProfile(state.profiles[0]);
        state.isNew = false;
      } else {
        state.selectedId = null;
        state.draft = null;
        state.isNew = false;
      }
      state.dirty = false;
      state.errors = {};
    }
  }

  function upsertProfileLocal(saved) {
    const index = state.profiles.findIndex((profile) => profile.id === saved.id);
    if (index >= 0) state.profiles[index] = saved;
    else state.profiles.push(saved);
  }

  // ---------------------------------------------------------------------------
  // Валидация
  // ---------------------------------------------------------------------------

  function parseIpv4(value) {
    const text = String(value || "").trim();
    const parts = text.split(".");
    if (parts.length !== 4) return null;
    let result = 0;
    for (const part of parts) {
      if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
      const octet = Number(part);
      if (octet > 255) return null;
      result = result * 256 + octet;
    }
    return result >>> 0;
  }

  function isValidMask(value) {
    const mask = parseIpv4(value);
    if (mask === null || mask === 0) return false;
    const inverted = ~mask >>> 0;
    return ((inverted & ((inverted + 1) >>> 0)) >>> 0) === 0;
  }

  function validateDraft(draft) {
    const errors = {};
    const name = draft.name.trim();

    if (!name) errors.name = "Введите название профиля";
    else if ([...name].length > 48) errors.name = "Название не должно превышать 48 символов";

    if (!draft.adapterId) errors.adapterId = "Выберите сетевой адаптер";

    if (
      name &&
      state.profiles.some(
        (profile) => profile.id !== draft.id && profile.name.trim().toLowerCase() === name.toLowerCase()
      )
    ) {
      errors.name = "Профиль с таким названием уже существует";
    }

    if (draft.ipMode === "static") {
      const ip = parseIpv4(draft.ipAddress);
      if (!draft.ipAddress.trim()) errors.ipAddress = "Введите IP-адрес";
      else if (ip === null) errors.ipAddress = "Некорректный IPv4-адрес. Пример: 192.168.1.50";
      else if (ip === 0 || ip === 0xffffffff) errors.ipAddress = "Этот IP-адрес нельзя назначить";

      const mask = parseIpv4(draft.subnetMask);
      if (!draft.subnetMask.trim()) errors.subnetMask = "Введите маску подсети";
      else if (mask === null) errors.subnetMask = "Некорректная маска. Пример: 255.255.255.0";
      else if (mask === 0) errors.subnetMask = "Маска не может быть 0.0.0.0";
      else if (!isValidMask(draft.subnetMask)) {
        errors.subnetMask = "Маска должна быть непрерывной, например 255.255.255.0";
      }

      const gatewayText = draft.gateway.trim();
      if (gatewayText) {
        const gateway = parseIpv4(gatewayText);
        if (gateway === null) errors.gateway = "Некорректный IPv4-адрес шлюза";
        else if (gateway === 0 || gateway === 0xffffffff) errors.gateway = "Этот адрес нельзя использовать как шлюз";
        else if (ip !== null && gateway === ip) errors.gateway = "Шлюз не может совпадать с IP-адресом";
      }
    }

    if (draft.dnsMode === "manual") {
      const dnsPrimary = parseIpv4(draft.dnsPrimary);
      if (!draft.dnsPrimary.trim()) errors.dnsPrimary = "Введите адрес DNS-сервера";
      else if (dnsPrimary === null || dnsPrimary === 0 || dnsPrimary === 0xffffffff) {
        errors.dnsPrimary = "Некорректный IPv4-адрес DNS";
      }

      const secondaryText = draft.dnsSecondary.trim();
      if (secondaryText) {
        const dnsSecondary = parseIpv4(secondaryText);
        if (dnsSecondary === null || dnsSecondary === 0 || dnsSecondary === 0xffffffff) {
          errors.dnsSecondary = "Некорректный IPv4-адрес DNS";
        }
      }
    }

    return errors;
  }

  // ---------------------------------------------------------------------------
  // Отрисовка: заголовок, навигация
  // ---------------------------------------------------------------------------

  function renderChrome() {
    document.querySelectorAll(".nav-item").forEach((button) => {
      button.classList.toggle("active", button.dataset.view === state.view);
    });

    const count = document.getElementById("nav-profile-count");
    if (count) count.textContent = String(state.profiles.length);

    const titleKeys = document.getElementById("title-hotkey-keys");
    if (titleKeys) titleKeys.innerHTML = renderKeys(state.settings.hotkey);

    const tipKeys = document.getElementById("nav-tip-keys");
    if (tipKeys) tipKeys.innerHTML = renderKeys(state.settings.hotkey);

    const chip = document.getElementById("title-spotlight-btn");
    if (chip) chip.title = `Быстрый выбор профиля (${prettyHotkey(state.settings.hotkey)})`;

    const statusDot = document.getElementById("nav-status-dot");
    if (statusDot) statusDot.className = `status-dot ${state.elevated ? "ok" : ""}`;

    const statusText = document.getElementById("nav-status-text");
    if (statusText) {
      statusText.textContent = state.elevated
        ? "Запущено от администратора"
        : "Обычный режим · UAC при применении";
    }
  }

  function renderView() {
    const root = document.getElementById("view-root");
    if (!root) return;

    if (state.fatalError) {
      root.innerHTML = `
        <section class="view profiles-view">
          <div class="loading-state">
            <div class="empty-state-card">
              <div class="empty-icon">${icon("circleAlert")}</div>
              <h3>Не удалось загрузить данные приложения</h3>
              <p>${esc(state.fatalError)}</p>
              <button class="btn btn-accent" type="button" data-action="reload-app" style="margin-top:8px">Повторить</button>
            </div>
          </div>
        </section>`;
      return;
    }

    if (state.loading) {
      root.innerHTML = loadingViewHtml();
      return;
    }

    if (state.view === "adapters") {
      root.innerHTML = adaptersViewHtml();
      return;
    }
    if (state.view === "settings") {
      root.innerHTML = settingsViewHtml();
      return;
    }
    root.innerHTML = profilesViewHtml();
    updateEditorMeta();
  }

  function refreshUI() {
    renderChrome();
    renderView();
    syncApplyProgressElapsedTimer(state.applyProgress);
  }

  function loadingViewHtml() {
    return `
      <section class="view profiles-view">
        <div class="view-header">
          <div class="view-heading">
            <h1>Профили сети</h1>
            <p>Сохраняйте конфигурации адаптера и переключайтесь между ними горячей клавишей.</p>
          </div>
        </div>
        <div class="profiles-layout">
          <aside class="profile-panel surface">
            <div class="skeleton" style="height:36px;margin:2px 2px 14px"></div>
            <div class="skeleton" style="height:56px;margin-bottom:6px"></div>
            <div class="skeleton" style="height:56px"></div>
          </aside>
          <section class="editor-panel surface">
            <div class="loading-state">
              <span class="spinner" style="width:24px;height:24px;border-width:2.5px;color:var(--accent)"></span>
              <span style="font-size:12.5px;color:var(--text-secondary)">Загрузка профилей и сетевых адаптеров…</span>
            </div>
          </section>
        </div>
      </section>`;
  }

  // ---------------------------------------------------------------------------
  // Отрисовка: профили
  // ---------------------------------------------------------------------------

  function profilesViewHtml() {
    return `
      <section class="view profiles-view">
        <div class="view-header">
          <div class="view-heading">
            <h1>Профили сети</h1>
            <p>Сохраняйте конфигурации адаптера и переключайтесь между ними горячей клавишей.</p>
          </div>
          <div class="view-actions">
            <button class="btn btn-accent" type="button" data-action="new-profile" ${state.applying || state.saving ? "disabled" : ""}>
              ${icon("plus")}<span>Новый профиль</span>
            </button>
          </div>
        </div>
        <div class="profiles-layout">
          <aside class="profile-panel surface">
            <div class="panel-search">
              ${icon("search")}
              <input id="profile-search" type="text" placeholder="Поиск профиля…" value="${esc(state.search)}" autocomplete="off" spellcheck="false" aria-label="Поиск профиля" />
            </div>
            <div class="profile-list" id="profile-list">${profileListHtml()}</div>
          </aside>
          ${state.draft ? editorPanelHtml() : editorEmptyHtml()}
        </div>
      </section>`;
  }

  function profileListHtml() {
    const query = state.search.trim().toLowerCase();
    if (!state.profiles.length) {
      return `<div class="list-empty">Сохранённых профилей пока нет.<br />Создайте первый профиль, чтобы быстро переключать сеть.</div>`;
    }

    const filtered = state.profiles.filter((profile) => {
      if (!query) return true;
      const haystack = [profile.name, profile.adapterName, profile.ipAddress, profile.gateway, profile.dnsPrimary]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });

    if (!filtered.length) {
      return `<div class="list-empty">Ничего не найдено.<br />Попробуйте изменить запрос.</div>`;
    }

    return filtered
      .map((profile) => {
        const active = !state.isNew && profile.id === state.selectedId;
        const adapter = profile.adapterName || "Адаптер не выбран";
        const mode = profile.ipMode === "static" ? profile.ipAddress || "Статический IP" : "DHCP";
        return `
          <button class="profile-item ${active ? "active" : ""}" type="button" data-action="select-profile" data-id="${esc(profile.id)}" title="${esc(profile.name)} — ${esc(adapter)}, ${esc(mode)}">
            <span class="profile-icon">${icon("wifi")}</span>
            <span class="profile-info">
              <span class="profile-name">${esc(profile.name)}</span>
              <span class="profile-meta">${esc(adapter)}<span class="dot"> · </span>${esc(mode)}</span>
            </span>
            <span class="profile-chevron">${icon("chevronRight")}</span>
          </button>`;
      })
      .join("");
  }

  function editorEmptyHtml() {
    return `
      <section class="editor-panel surface">
        <div class="editor-empty">
          <div class="empty-art" aria-hidden="true">
            <div class="empty-orbit"></div>
            <div class="empty-orbit two"></div>
            <span class="empty-dot d1"></span>
            <span class="empty-dot d2"></span>
            <span class="empty-dot d3"></span>
            <div class="empty-core">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                <rect x="2.5" y="13.5" width="19" height="7.5" rx="2" />
                <path d="M6.5 17.3h.01M10.2 17.3h.01" />
                <path d="M12 13.5V8.5" />
                <path d="M7.5 8.5h9" />
                <path d="M12 8.5V5" />
                <path d="M9 5h6" />
              </svg>
            </div>
          </div>
          <h2>Создайте первый профиль сети</h2>
          <p>Укажите адаптер, IP-адрес, маску, шлюз и DNS. Профиль сохранится на компьютере — применить его можно из редактора или через быстрый вызов.</p>
          <div class="empty-features">
            <span class="empty-feature">${icon("save")}Поля сохраняются в профиль</span>
            <span class="empty-feature">${icon("shield")}Применение через Windows netsh</span>
            <span class="empty-feature">${icon("bolt")}Вызов из любого приложения</span>
          </div>
          <button class="btn btn-accent" type="button" data-action="new-profile">
            ${icon("plus")}<span>Создать профиль</span>
          </button>
        </div>
      </section>`;
  }

  function editorBadgeClass() {
    if (state.isNew) return "editor-badge new";
    if (state.dirty) return "editor-badge dirty";
    return "editor-badge";
  }

  function editorBadgeInner() {
    if (state.saving) {
      return `<span class="spinner" style="width:11px;height:11px;border-width:1.5px"></span>Сохранение`;
    }
    if (state.applying) {
      return `<span class="spinner" style="width:11px;height:11px;border-width:1.5px"></span>Применение`;
    }
    if (state.isNew) {
      return `<span class="status-dot"></span>Новый профиль`;
    }
    if (state.dirty) {
      return `<span class="status-dot"></span>Есть изменения`;
    }
    return `<span class="status-dot"></span>Сохранено`;
  }

  function saveStateInfo() {
    if (state.saving) return { text: "Сохранение…", cls: "" };
    if (state.applying) return { text: "Применение настроек…", cls: "" };
    if (Object.keys(state.errors).length) return { text: "Проверьте выделенные поля", cls: "error" };
    if (state.dirty) return { text: "Есть несохранённые изменения", cls: "dirty" };
    if (state.isNew) return { text: "Профиль ещё не сохранён", cls: "dirty" };
    return { text: "Все изменения сохранены", cls: "" };
  }

  function fieldErrorHtml(key, message) {
    if (!message) return "";
    return `<div class="field-error" data-error-for="${key}">${icon("circleAlert")}<span>${esc(message)}</span></div>`;
  }

  function adapterInsightHtml(adapter) {
    if (adapter) {
      const info = statusInfo(adapter.status);
      const currentIp = Array.isArray(adapter.ipv4) && adapter.ipv4.length ? ` · ${adapter.ipv4.join(", ")}` : "";
      const dhcp = adapter.dhcp ? " · DHCP" : "";
      return `<span class="status-dot ${info.tone}"></span><span class="insight-text"><strong>${esc(adapter.name)}</strong> — ${esc(info.label)}${esc(currentIp)}${esc(dhcp)}</span>`;
    }
    if (state.adaptersRefreshing || state.adaptersLoading) {
      return `<span class="status-dot"></span><span class="insight-text">Загрузка списка сетевых адаптеров…</span>`;
    }
    if (state.adaptersError) {
      return `<span class="status-dot err"></span><span class="insight-text">${esc(state.adaptersError)}</span>`;
    }
    if (state.draft && state.draft.adapterId) {
      return `<span class="status-dot err"></span><span class="insight-text">Адаптер не найден в системе. Выберите другой из списка или обновите список.</span>`;
    }
    return `<span class="status-dot"></span><span class="insight-text">Адаптер не выбран. Профиль можно сохранить, но для применения нужно выбрать адаптер.</span>`;
  }

  function adapterOptionsHtml(draft) {
    if (!state.adapters.length) {
      let label = "Адаптеры не найдены";
      if (state.adaptersLoading || state.adaptersRefreshing) label = "Загрузка адаптеров…";
      else if (state.adaptersError) label = "Не удалось загрузить список";
      let html = `<option value="" ${!draft.adapterId ? "selected" : ""}>${esc(label)}</option>`;
      if (draft.adapterId) {
        html += `<option value="${esc(draft.adapterId)}" selected>${esc(draft.adapterName || "Выбранный адаптер")} — не найден</option>`;
      }
      return html;
    }

    const sorted = [...state.adapters].sort((a, b) => {
      const upDiff = Number(statusInfo(b.status).up) - Number(statusInfo(a.status).up);
      if (upDiff !== 0) return upDiff;
      return String(a.name || "").localeCompare(String(b.name || ""), "ru");
    });

    let html = `<option value="" ${!draft.adapterId ? "selected" : ""}>Выберите сетевой адаптер…</option>`;
    let found = false;
    for (const adapter of sorted) {
      const selected = draft.adapterId && adapter.id.toLowerCase() === draft.adapterId.toLowerCase();
      if (selected) found = true;
      html += `<option value="${esc(adapter.id)}" ${selected ? "selected" : ""}>${esc(adapter.name)} — ${esc(statusInfo(adapter.status).label)}</option>`;
    }
    if (draft.adapterId && !found) {
      html += `<option value="${esc(draft.adapterId)}" selected>${esc(draft.adapterName || "Выбранный адаптер")} — не найден</option>`;
    }
    return html;
  }

  function editorPanelHtml() {
    const d = state.draft;
    const errs = state.errors || {};
    const busy = state.saving || state.applying;
    const staticMode = d.ipMode === "static";
    const manualDns = d.dnsMode === "manual";
    const adapter = state.adapters.find((item) => item.id.toLowerCase() === String(d.adapterId || "").toLowerCase());
    const disabledAttr = busy ? "disabled" : "";
    const saveInfo = saveStateInfo();

    return `
      <section class="editor-panel surface" id="editor-panel">
        <div class="editor-scroll">
          <div class="editor-head">
            <div>
              <div class="editor-title" id="editor-title">${esc(state.isNew ? "Новый профиль" : d.name.trim() || "Настройки профиля")}</div>
              <div class="editor-sub">${state.isNew ? "Заполните параметры и сохраните профиль" : "Настройки сохранённого профиля"}</div>
            </div>
            <div id="editor-badge" class="${editorBadgeClass()}">${editorBadgeInner()}</div>
          </div>

          ${applyProgressHtml()}

          <div class="form-section">
            <div class="field">
              <label class="field-label" for="f-name">Название профиля<span class="required">*</span></label>
              <input class="input ${errs.name ? "invalid" : ""}" id="f-name" data-field="name" type="text" maxlength="48" placeholder="Например, Офис — статический IP" value="${esc(d.name)}" autocomplete="off" spellcheck="false" ${errs.name ? 'aria-invalid="true"' : ""} ${disabledAttr} />
              ${fieldErrorHtml("name", errs.name)}
            </div>
          </div>

          <div class="form-section">
            <div class="section-head">
              <div>
                <div class="section-title">${icon("adapter")}Сетевой адаптер</div>
                <div class="section-hint">Параметры профиля будут применяться именно к этому адаптеру.</div>
              </div>
            </div>
            <div class="field">
              <label class="field-label" for="f-adapter">Адаптер<span class="required">*</span></label>
              <div class="adapter-row">
                <div class="select-wrap">
                  <select class="select ${errs.adapterId ? "invalid" : ""}" id="f-adapter" data-field="adapterId" ${disabledAttr}>
                    ${adapterOptionsHtml(d)}
                  </select>
                  ${icon("chevronDown")}
                </div>
                <button class="icon-btn" type="button" data-action="refresh-adapters" title="Обновить список адаптеров" aria-label="Обновить список адаптеров" ${busy || state.adaptersRefreshing ? "disabled" : ""}>
                  ${state.adaptersRefreshing ? '<span class="spinner"></span>' : icon("refresh")}
                </button>
              </div>
              ${fieldErrorHtml("adapterId", errs.adapterId)}
              <div class="adapter-insight">${adapterInsightHtml(adapter)}</div>
            </div>
          </div>

          <div class="form-section">
            <div class="section-head">
              <div>
                <div class="section-title">${icon("target")}IPv4</div>
                <div class="section-hint">Автоматически — адрес выдаёт DHCP-сервер; вручную — фиксированные параметры.</div>
              </div>
              <div class="segmented" role="radiogroup" aria-label="Режим назначения IPv4">
                <button class="seg-btn ${!staticMode ? "active" : ""}" type="button" role="radio" aria-checked="${!staticMode}" data-action="set-ip-mode" data-mode="dhcp" ${disabledAttr}>Автоматически</button>
                <button class="seg-btn ${staticMode ? "active" : ""}" type="button" role="radio" aria-checked="${staticMode}" data-action="set-ip-mode" data-mode="static" ${disabledAttr}>Вручную</button>
              </div>
            </div>
            <div class="fields-grid ${staticMode ? "" : "is-disabled"}">
              <div class="field">
                <label class="field-label" for="f-ip-address">IP-адрес${staticMode ? '<span class="required">*</span>' : ""}</label>
                <input class="input mono ${errs.ipAddress ? "invalid" : ""}" id="f-ip-address" data-field="ipAddress" type="text" inputmode="decimal" placeholder="192.168.1.50" value="${esc(d.ipAddress)}" autocomplete="off" spellcheck="false" ${staticMode ? "" : "disabled"} ${errs.ipAddress ? 'aria-invalid="true"' : ""} ${disabledAttr} />
                ${staticMode ? fieldErrorHtml("ipAddress", errs.ipAddress) : ""}
              </div>
              <div class="field">
                <label class="field-label" for="f-subnet-mask">Маска подсети${staticMode ? '<span class="required">*</span>' : ""}</label>
                <input class="input mono ${errs.subnetMask ? "invalid" : ""}" id="f-subnet-mask" data-field="subnetMask" type="text" inputmode="decimal" placeholder="255.255.255.0" value="${esc(d.subnetMask)}" autocomplete="off" spellcheck="false" ${staticMode ? "" : "disabled"} ${errs.subnetMask ? 'aria-invalid="true"' : ""} ${disabledAttr} />
                ${staticMode ? fieldErrorHtml("subnetMask", errs.subnetMask) : ""}
              </div>
              <div class="field span-2">
                <label class="field-label" for="f-gateway">Основной шлюз</label>
                <input class="input mono ${errs.gateway ? "invalid" : ""}" id="f-gateway" data-field="gateway" type="text" inputmode="decimal" placeholder="192.168.1.1 — можно оставить пустым" value="${esc(d.gateway)}" autocomplete="off" spellcheck="false" ${staticMode ? "" : "disabled"} ${errs.gateway ? 'aria-invalid="true"' : ""} ${disabledAttr} />
                ${staticMode ? fieldErrorHtml("gateway", errs.gateway) : ""}
              </div>
            </div>
          </div>

          <div class="form-section">
            <div class="section-head">
              <div>
                <div class="section-title">${icon("globe")}DNS</div>
                <div class="section-hint">DNS можно задать вручную независимо от режима IPv4.</div>
              </div>
              <div class="segmented" role="radiogroup" aria-label="Режим DNS">
                <button class="seg-btn ${!manualDns ? "active" : ""}" type="button" role="radio" aria-checked="${!manualDns}" data-action="set-dns-mode" data-mode="auto" ${disabledAttr}>Автоматически</button>
                <button class="seg-btn ${manualDns ? "active" : ""}" type="button" role="radio" aria-checked="${manualDns}" data-action="set-dns-mode" data-mode="manual" ${disabledAttr}>Вручную</button>
              </div>
            </div>
            <div class="fields-grid ${manualDns ? "" : "is-disabled"}">
              <div class="field">
                <label class="field-label" for="f-dns-primary">Предпочитаемый DNS${manualDns ? '<span class="required">*</span>' : ""}</label>
                <input class="input mono ${errs.dnsPrimary ? "invalid" : ""}" id="f-dns-primary" data-field="dnsPrimary" type="text" inputmode="decimal" placeholder="1.1.1.1" value="${esc(d.dnsPrimary)}" autocomplete="off" spellcheck="false" ${manualDns ? "" : "disabled"} ${errs.dnsPrimary ? 'aria-invalid="true"' : ""} ${disabledAttr} />
                ${manualDns ? fieldErrorHtml("dnsPrimary", errs.dnsPrimary) : ""}
              </div>
              <div class="field">
                <label class="field-label" for="f-dns-secondary">Альтернативный DNS</label>
                <input class="input mono ${errs.dnsSecondary ? "invalid" : ""}" id="f-dns-secondary" data-field="dnsSecondary" type="text" inputmode="decimal" placeholder="8.8.8.8 — необязательно" value="${esc(d.dnsSecondary)}" autocomplete="off" spellcheck="false" ${manualDns ? "" : "disabled"} ${errs.dnsSecondary ? 'aria-invalid="true"' : ""} ${disabledAttr} />
                ${manualDns ? fieldErrorHtml("dnsSecondary", errs.dnsSecondary) : ""}
              </div>
            </div>
          </div>
        </div>

        <div class="editor-actions">
          <div class="actions-left">
            ${
              !state.isNew && d.id
                ? `<button class="btn btn-subtle btn-delete" type="button" data-action="delete-profile" title="Удалить профиль" aria-label="Удалить профиль" ${busy ? "disabled" : ""}>${icon("trash")}</button>`
                : ""
            }
            <span class="save-state ${saveInfo.cls}" id="save-state"><span class="state-dot"></span><span id="save-state-text">${esc(saveInfo.text)}</span></span>
          </div>
          <div class="actions-right">
            <button class="btn btn-subtle" id="btn-save" type="button" data-action="save-profile" ${busy ? "disabled" : ""}>
              ${state.saving ? '<span class="spinner"></span><span>Сохранение…</span>' : "<span>Сохранить</span>"}
            </button>
            <button class="btn btn-accent btn-apply" id="btn-apply" type="button" data-action="apply-profile" ${busy ? "disabled" : ""}>
              ${state.applying ? '<span class="spinner"></span><span>Применяется…</span>' : `${icon("bolt")}<span>Применить</span>`}
            </button>
          </div>
        </div>
      </section>`;
  }

  function updateEditorMeta() {
    const badge = document.getElementById("editor-badge");
    if (badge) {
      badge.className = editorBadgeClass();
      setHtmlIfChanged(badge, editorBadgeInner());
    }

    const saveInfo = saveStateInfo();
    const stateEl = document.getElementById("save-state");
    if (stateEl) {
      stateEl.className = `save-state ${saveInfo.cls}`;
      const textEl = document.getElementById("save-state-text");
      if (textEl && textEl.textContent !== saveInfo.text) textEl.textContent = saveInfo.text;
    }

    const busy = state.saving || state.applying;
    const saveBtn = document.getElementById("btn-save");
    if (saveBtn) {
      saveBtn.disabled = busy;
      setHtmlIfChanged(
        saveBtn,
        state.saving ? '<span class="spinner"></span><span>Сохранение…</span>' : "<span>Сохранить</span>"
      );
    }
    const applyBtn = document.getElementById("btn-apply");
    if (applyBtn) {
      applyBtn.disabled = busy;
      setHtmlIfChanged(
        applyBtn,
        state.applying
          ? '<span class="spinner"></span><span>Применяется…</span>'
          : `${icon("bolt")}<span>Применить</span>`
      );
    }
    const deleteBtn = document.querySelector('#editor-panel [data-action="delete-profile"]');
    if (deleteBtn) deleteBtn.disabled = busy;
    const newBtn = document.querySelector('.profiles-view [data-action="new-profile"]');
    if (newBtn) newBtn.disabled = busy;
  }

  function rerenderEditorPanel() {
    const old = document.getElementById("editor-panel");
    if (!old || !state.draft) {
      renderView();
      return;
    }
    const scroller = old.querySelector(".editor-scroll");
    const scrollTop = scroller ? scroller.scrollTop : 0;
    old.outerHTML = editorPanelHtml();
    const nextScroller = document.querySelector("#editor-panel .editor-scroll");
    if (nextScroller) nextScroller.scrollTop = scrollTop;
  }

  function clearFieldError(field) {
    if (!state.errors[field]) return;
    delete state.errors[field];
    const input = document.querySelector(`[data-field="${field}"]`);
    if (input) {
      input.classList.remove("invalid");
      input.removeAttribute("aria-invalid");
    }
    const error = document.querySelector(`[data-error-for="${field}"]`);
    if (error) error.remove();
  }

  function scrollToFirstError() {
    requestAnimationFrame(() => {
      const first = document.querySelector("#view-root .invalid");
      if (first) {
        first.focus({ preventScroll: true });
        first.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Отрисовка: адаптеры
  // ---------------------------------------------------------------------------

  function adaptersViewHtml() {
    const refreshing = state.adaptersRefreshing || state.adaptersLoading;
    let content = "";

    if (!state.adapters.length && refreshing) {
      content = [0, 1, 2]
        .map(
          () => `
          <div class="adapter-card skeleton-card" aria-hidden="true">
            <div class="adapter-card-head">
              <div class="skeleton icon"></div>
              <div style="flex:1">
                <div class="skeleton title"></div>
                <div class="skeleton line short"></div>
              </div>
            </div>
            <div class="skeleton line"></div>
            <div class="skeleton line" style="width:78%"></div>
          </div>`
        )
        .join("");
    } else if (!state.adapters.length) {
      content = `
        <div class="empty-state-card">
          <div class="empty-icon">${icon("adapter")}</div>
          <h3>Сетевые адаптеры не найдены</h3>
          <p>${esc(state.adaptersError || "Windows не вернула ни одного сетевого интерфейса. Проверьте оборудование и обновите список.")}</p>
          <button class="btn btn-accent" type="button" data-action="refresh-adapters" style="margin-top:8px">${icon("refresh")}<span>Обновить</span></button>
        </div>`;
    } else {
      content = [...state.adapters]
        .sort((a, b) => {
          const upDiff = Number(statusInfo(b.status).up) - Number(statusInfo(a.status).up);
          if (upDiff !== 0) return upDiff;
          return String(a.name || "").localeCompare(String(b.name || ""), "ru");
        })
        .map(adapterCardHtml)
        .join("");
    }

    return `
      <section class="view scroll-view adapters-view">
        <div class="view-header">
          <div class="view-heading">
            <h1>Сетевые адаптеры</h1>
            <p>Текущее состояние интерфейсов Windows. Параметры из профилей применяются к выбранному адаптеру.</p>
          </div>
          <div class="view-actions">
            <button class="btn btn-subtle" type="button" data-action="refresh-adapters" ${refreshing ? "disabled" : ""}>
              ${refreshing ? '<span class="spinner"></span><span>Обновление…</span>' : `${icon("refresh")}<span>Обновить</span>`}
            </button>
          </div>
        </div>

        <div class="info-banner">
          ${icon("info")}
          <span>Список формируется средствами Windows. Настройки применяются через <strong>netsh</strong> с правами администратора: если IPCHM запущена в обычном режиме, появится запрос UAC.</span>
        </div>

        ${
          state.adaptersError && state.adapters.length
            ? `<div class="info-banner error">${icon("circleAlert")}<span>${esc(state.adaptersError)}</span></div>`
            : ""
        }

        <div class="adapters-grid">${content}</div>
      </section>`;
  }

  function adapterCardHtml(adapter) {
    const info = statusInfo(adapter.status);
    const ipv4 = Array.isArray(adapter.ipv4) && adapter.ipv4.length
      ? adapter.ipv4
          .map((ip, index) => `${esc(ip)}${Array.isArray(adapter.prefixes) && adapter.prefixes[index] != null ? `/${esc(adapter.prefixes[index])}` : ""}`)
          .join("<br />")
      : "—";
    const gateways = Array.isArray(adapter.gateway) && adapter.gateway.length ? adapter.gateway.map(esc).join("<br />") : "—";
    const dns = Array.isArray(adapter.dns) && adapter.dns.length ? adapter.dns.map(esc).join("<br />") : "Автоматически (DHCP)";
    const mode = adapter.dhcp ? "DHCP" : "Статический IP";
    const pillTone = info.up ? "ok" : info.tone;

    return `
      <article class="adapter-card">
        <div class="adapter-card-head">
          <div class="adapter-card-icon">${icon(info.up ? "wifi" : "adapter")}</div>
          <div class="adapter-card-titles">
            <div class="adapter-name-row">
              <span class="adapter-name">${esc(adapter.name || "Без имени")}</span>
              <span class="pill ${pillTone}"><span class="status-dot ${pillTone}"></span>${esc(info.label)}</span>
            </div>
            <div class="adapter-desc">${esc(adapter.description || "Описание недоступно")}</div>
          </div>
        </div>
        <div class="adapter-meta">
          <div class="meta-item">
            <span class="meta-label">IPv4-адрес</span>
            <span class="meta-value mono ${Array.isArray(adapter.ipv4) && adapter.ipv4.length ? "" : "muted"}">${ipv4}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Основной шлюз</span>
            <span class="meta-value mono ${Array.isArray(adapter.gateway) && adapter.gateway.length ? "" : "muted"}">${gateways}</span>
          </div>
          <div class="meta-item wide">
            <span class="meta-label">DNS-серверы</span>
            <span class="meta-value mono ${Array.isArray(adapter.dns) && adapter.dns.length ? "" : "muted"}">${dns}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Режим IPv4</span>
            <span class="meta-value">${mode}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">MAC-адрес</span>
            <span class="meta-value mono">${esc(adapter.mac || "—")}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Скорость канала</span>
            <span class="meta-value">${esc(adapter.linkSpeed || "—")}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Индекс интерфейса</span>
            <span class="meta-value">${esc(adapter.ifIndex ?? "—")}</span>
          </div>
        </div>
      </article>`;
  }

  // ---------------------------------------------------------------------------
  // Отрисовка: параметры
  // ---------------------------------------------------------------------------

  function hotkeyCardBodyHtml() {
    const busy = state.hotkeySaving;
    if (state.recordingHotkey) {
      return `
        <div class="hotkey-display">
          <div class="hotkey-keys recording"><span class="record-text">Нажмите новое сочетание…</span></div>
          <div class="hotkey-actions">
            <button class="btn btn-subtle" type="button" data-action="cancel-record-hotkey">Отмена</button>
          </div>
        </div>
        ${state.hotkeyError ? `<div class="hotkey-error">${icon("circleAlert")}<span>${esc(state.hotkeyError)}</span></div>` : ""}
        <div class="settings-hint">Используйте Ctrl, Alt или Shift вместе с буквой, цифрой, Space или F1–F12. Esc — отмена.</div>`;
    }

    if (busy) {
      return `
        <div class="hotkey-display">
          <div class="hotkey-keys"><span class="spinner" style="color:var(--accent)"></span><span class="record-text">Регистрация сочетания…</span></div>
        </div>`;
    }

    return `
      <div class="hotkey-display">
        <div class="hotkey-keys" aria-label="Текущее сочетание клавиш">${renderKeys(state.settings.hotkey, true)}</div>
        <div class="hotkey-actions">
          <button class="btn btn-accent" type="button" data-action="start-record-hotkey">${icon("keyboard")}<span>Изменить</span></button>
          ${
            state.settings.hotkey !== DEFAULT_HOTKEY
              ? `<button class="btn btn-subtle" type="button" data-action="reset-hotkey">Сбросить</button>`
              : ""
          }
          <button class="btn btn-subtle" type="button" data-action="test-hotkey">${icon("sparkles")}<span>Проверить</span></button>
        </div>
      </div>
      ${state.hotkeyError ? `<div class="hotkey-error">${icon("circleAlert")}<span>${esc(state.hotkeyError)}</span></div>` : ""}
      <div class="settings-hint">Сочетание должно содержать модификатор (Ctrl, Alt или Shift). Если комбинация уже занята другой программой, выберите другую.</div>`;
  }

  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} МБ`;
    if (value >= 1024) return `${Math.round(value / 1024)} КБ`;
    return `${value} Б`;
  }

  function updateStatusText() {
    if (state.updateInstalling) {
      const progress = state.updateProgress || {};
      if (progress.stage === "installing") {
        return "Установка обновления и перезапуск приложения…";
      }
      const downloaded = Number(progress.downloaded) || 0;
      const total = progress.total == null ? null : Number(progress.total);
      if (total && total > 0) {
        const percent = Math.min(100, Math.round((downloaded / total) * 100));
        return `Загрузка обновления… ${percent}% (${formatBytes(downloaded)} из ${formatBytes(total)})`;
      }
      return downloaded > 0
        ? `Загрузка обновления… ${formatBytes(downloaded)}`
        : "Загрузка обновления…";
    }
    if (state.updateChecking) return "Проверка обновлений…";
    if (state.updateStatus) return state.updateStatus;
    if (state.updateInfo) return `Доступно обновление ${state.updateInfo.version}.`;
    return "Проверка выполняется автоматически при запуске приложения.";
  }

  function updateProgressPercent() {
    const progress = state.updateProgress || {};
    const total = progress.total == null ? null : Number(progress.total);
    if (!total || total <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round(((Number(progress.downloaded) || 0) / total) * 100)));
  }

  function updateUpdateProgressDom() {
    const text = document.getElementById("update-status-text");
    if (text) {
      text.textContent = updateStatusText();
      text.className = `row-desc update-status ${state.updateStatusKind || ""}`;
    }
    const progress = document.getElementById("update-progress");
    if (progress) progress.hidden = !state.updateInstalling;
    const bar = document.getElementById("update-progress-bar");
    if (bar) {
      bar.style.width = `${state.updateInstalling ? updateProgressPercent() : 0}%`;
    }
  }

  function settingsViewHtml() {
    const warning = state.hotkeyWarning
      ? `<div class="info-banner warning">${icon("circleAlert")}<span>${esc(state.hotkeyWarning)}</span></div>`
      : "";
    const updateNotes =
      state.updateInfo && state.updateInfo.notes && !state.updateInstalling
        ? `<div class="update-notes markdown-body">${markdownToHtml(state.updateInfo.notes)}</div>`
        : "";
    const updateButtons = [
      state.updateInfo && !state.updateInstalling
        ? `<button class="btn btn-accent" type="button" data-action="install-update">${icon("download")}<span>Обновить до ${esc(state.updateInfo.version)}</span></button>`
        : "",
      `<button class="btn btn-subtle" type="button" data-action="check-updates" ${state.updateChecking || state.updateInstalling ? "disabled" : ""}>
        ${state.updateChecking ? '<span class="spinner"></span><span>Проверка…</span>' : `${icon("refresh")}<span>Проверить обновления</span>`}
      </button>`,
    ].join("");

    return `
      <section class="view scroll-view settings-view">
        <div class="view-header">
          <div class="view-heading">
            <h1>Параметры</h1>
            <p>Горячая клавиша, поведение в трее и сведения о приложении.</p>
          </div>
        </div>

        <div class="settings-wrap">
          ${warning}

          <div class="settings-card">
            <div class="settings-card-head">
              <div class="settings-icon">${icon("keyboard")}</div>
              <div class="settings-titles">
                <div class="settings-title">Быстрый вызов профилей</div>
                <div class="settings-desc">Нажмите сочетание в любом приложении — поверх окон появится список сохранённых профилей. Стрелки — выбор, Enter — применить, Esc — закрыть.</div>
              </div>
            </div>
            <div class="settings-body">${hotkeyCardBodyHtml()}</div>
          </div>

          <div class="settings-card">
            <div class="settings-card-head">
              <div class="settings-icon">${icon("window")}</div>
              <div class="settings-titles">
                <div class="settings-title">Окно и системный трей</div>
                <div class="settings-desc">IPCHM остаётся в области уведомлений и всегда готова к быстрому переключению сети.</div>
              </div>
            </div>
            <div class="settings-body">
              <div class="settings-row">
                <div>
                  <div class="row-title">Сворачивать в трей</div>
                  <div class="row-desc">Кнопки «Свернуть» и «Закрыть» скрывают окно в трей. Приложение продолжает работать, а профили доступны по горячей клавише. Полный выход — через меню значка в трее.</div>
                </div>
                <span class="pill ok"><span class="status-dot ok"></span>Включено</span>
              </div>
              <div class="settings-row">
                <div>
                  <div class="row-title">Скрыть окно сейчас</div>
                  <div class="row-desc">Окно закроется, а IPCHM останется в трее. Вернуть его можно щелчком по значку или повторным запуском приложения.</div>
                </div>
                <button class="btn btn-subtle" type="button" data-action="hide-to-tray">${icon("window")}<span>Свернуть в трей</span></button>
              </div>
            </div>
          </div>

          <div class="settings-card">
            <div class="settings-card-head">
              <div class="settings-icon">${icon("download")}</div>
              <div class="settings-titles">
                <div class="settings-title">Обновления</div>
                <div class="settings-desc">IPCHM проверяет новые версии в GitHub Releases и может установить их автоматически с перезапуском приложения.</div>
              </div>
            </div>
            <div class="settings-body">
              <div class="settings-row update-row">
                <div class="update-info">
                  <div class="row-title">Версия ${esc(state.version)}</div>
                  <div class="row-desc update-status ${esc(state.updateStatusKind || "")}" id="update-status-text">${esc(updateStatusText())}</div>
                  <div class="update-progress" id="update-progress" ${state.updateInstalling ? "" : "hidden"}>
                    <div class="update-progress-bar" id="update-progress-bar" style="width:${state.updateInstalling ? updateProgressPercent() : 0}%"></div>
                  </div>
                  ${updateNotes}
                </div>
                <div class="update-actions">${updateButtons}</div>
              </div>
              <div class="update-log-head">
                <div>
                  <div class="row-title">Журнал обновлений</div>
                  <div class="row-desc">Проверки, загрузка, установка и результат после перезапуска. Журнал сохраняется на этом компьютере.</div>
                </div>
                <button class="btn btn-subtle update-log-clear" type="button" data-action="clear-update-log" ${Array.isArray(state.updateLog) && state.updateLog.length ? "" : "disabled"}>Очистить</button>
              </div>
              <div class="update-log" id="update-log" aria-live="polite">${updateLogHtml()}</div>
            </div>
          </div>

          <div class="settings-card">
            <div class="settings-card-head">
              <div class="settings-icon">${icon("shield")}</div>
              <div class="settings-titles">
                <div class="settings-title">Права и хранение данных</div>
                <div class="settings-desc">Профили хранятся локально на этом компьютере и никуда не отправляются.</div>
              </div>
            </div>
            <div class="settings-body">
              <div class="about-grid">
                <div class="about-label">Применение настроек</div>
                <div class="about-value">Через системную утилиту <b>netsh</b>. Если IPCHM запущена без прав администратора, Windows покажет запрос UAC. При отмене запроса параметры адаптера не изменяются.</div>
                <div class="about-label">Текущий режим</div>
                <div class="about-value">${state.elevated ? "Запущено от имени администратора — UAC не потребуется." : "Обычные права — подтверждение UAC запрашивается при каждом применении."}</div>
                <div class="about-label">Хранилище профилей</div>
                <div class="about-value mono">${esc(state.dataDir || "—")}</div>
                <div class="about-label">Версия</div>
                <div class="about-value">IPCHM ${esc(state.version)} · Windows 10/11 (x64)</div>
              </div>
            </div>
          </div>

          <div class="settings-footer-actions">
            <span>IPCHM ${esc(state.version)} · профили сетевых адаптеров Windows</span>
            <button class="btn btn-danger" type="button" data-action="quit-app">${icon("power")}<span>Завершить работу</span></button>
          </div>
        </div>
      </section>`;
  }

  // ---------------------------------------------------------------------------
  // Модальные окна и уведомления
  // ---------------------------------------------------------------------------

  function renderModal() {
    const root = document.getElementById("modal-root");
    if (!root) return;
    const dialog = state.dialog;
    if (!dialog) {
      root.innerHTML = "";
      return;
    }

    const isDelete = dialog.type === "delete";
    const isUpdate = dialog.type === "update";
    root.innerHTML = `
      <div class="modal-backdrop" data-modal-backdrop="true">
        <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" aria-describedby="dialog-text">
          <div class="dialog-icon ${isUpdate ? "accent" : ""}">${icon(isDelete ? "trash" : isUpdate ? "download" : "circleAlert")}</div>
          <h3 id="dialog-title">${esc(dialog.title)}</h3>
          <p class="dialog-text" id="dialog-text">${esc(dialog.text)}</p>
          ${dialog.notesHtml ? `<div class="dialog-notes markdown-body">${dialog.notesHtml}</div>` : ""}
          <div class="dialog-actions">
            <button class="btn btn-subtle" type="button" data-dialog-cancel="true">${esc(dialog.cancelLabel || "Отмена")}</button>
            <button class="btn ${isDelete || dialog.confirmDanger ? "btn-danger-solid" : "btn-accent"}" type="button" data-dialog-confirm="true">${esc(dialog.confirmLabel || "Продолжить")}</button>
          </div>
        </div>
      </div>`;

    const cancel = root.querySelector("[data-dialog-cancel]");
    if (cancel) cancel.focus();
  }

  function openDialog(dialog) {
    state.dialog = dialog;
    renderModal();
  }

  function closeDialog() {
    state.dialog = null;
    renderModal();
  }

  function cancelDialog() {
    const dialog = state.dialog;
    if (!dialog) return;
    closeDialog();
    if (dialog.type === "update") {
      appendUpdateLog("info", "Обновление отложено пользователем.");
    }
    if (typeof dialog.onCancel === "function") dialog.onCancel();
  }

  function confirmDialog() {
    const dialog = state.dialog;
    if (!dialog) return;
    if (dialog.type === "delete") {
      closeDialog();
      deleteProfile(dialog.id, dialog.name);
      return;
    }
    closeDialog();
    if (typeof dialog.onConfirm === "function") dialog.onConfirm();
  }

  let toastCounter = 0;

  function dismissToast(element) {
    if (!element || !element.isConnected) return;
    clearTimeout(element._timer);
    element.classList.add("leaving");
    setTimeout(() => element.remove(), 190);
  }

  function showToast(message, kind = "info", duration) {
    const stack = document.getElementById("toast-stack");
    if (!stack) return;
    const toast = document.createElement("div");
    toast.className = `toast ${kind}`;
    toast.dataset.toastId = String(++toastCounter);
    const iconName = kind === "success" ? "checkCircle" : kind === "error" ? "circleAlert" : "info";
    toast.innerHTML = `
      <span class="toast-icon">${icon(iconName)}</span>
      <div class="toast-body">${esc(message)}</div>
      <button class="toast-close" type="button" aria-label="Закрыть уведомление">${icon("x")}</button>`;
    toast.querySelector(".toast-close").addEventListener("click", () => dismissToast(toast));
    stack.appendChild(toast);
    const timeout = duration ?? (kind === "error" ? 8000 : kind === "success" ? 4500 : 6000);
    toast._timer = setTimeout(() => dismissToast(toast), timeout);
    while (stack.children.length > 4) {
      const first = stack.firstElementChild;
      if (first) {
        clearTimeout(first._timer);
        first.remove();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Действия с профилями
  // ---------------------------------------------------------------------------

  function doSelectProfile(id) {
    const profile = state.profiles.find((item) => item.id === id);
    if (!profile) return;
    state.selectedId = id;
    state.draft = draftFromProfile(profile);
    state.isNew = false;
    state.dirty = false;
    state.errors = {};
    state.search = "";
    state.view = "profiles";
    refreshUI();
  }

  function requestSelectProfile(id) {
    if (!state.isNew && state.selectedId === id) return;
    const action = () => doSelectProfile(id);
    if (state.dirty) confirmDiscard(action);
    else action();
  }

  function doCreateNewDraft() {
    const draft = emptyDraft();
    const candidates = [...state.adapters].sort((a, b) => {
      const upDiff = Number(statusInfo(b.status).up) - Number(statusInfo(a.status).up);
      if (upDiff !== 0) return upDiff;
      return String(a.name || "").localeCompare(String(b.name || ""), "ru");
    });
    const preferred = candidates[0];
    if (preferred) {
      draft.adapterId = preferred.id;
      draft.adapterName = preferred.name || "";
    }
    state.view = "profiles";
    state.selectedId = null;
    state.draft = draft;
    state.isNew = true;
    state.dirty = false;
    state.errors = {};
    state.search = "";
    refreshUI();
    requestAnimationFrame(() => {
      const input = document.getElementById("f-name");
      if (input) input.focus();
    });
  }

  function confirmDiscard(action) {
    openDialog({
      type: "discard",
      title: "Не сохранять изменения?",
      text: state.isNew
        ? "Новый профиль ещё не сохранён. Если продолжить, введённые данные будут потеряны."
        : `Изменения в профиле «${state.draft.name.trim() || "Без названия"}» не сохранены. Если продолжить, они будут потеряны.`,
      confirmLabel: "Не сохранять",
      cancelLabel: "Остаться",
      confirmDanger: true,
      onConfirm: action,
    });
  }

  function requestNewProfile() {
    if (state.saving || state.applying) return;
    if (state.dirty) confirmDiscard(doCreateNewDraft);
    else doCreateNewDraft();
  }

  function requestDeleteProfile() {
    if (!state.draft || state.isNew || !state.draft.id || state.saving || state.applying) return;
    const name = state.draft.name.trim() || "Без названия";
    openDialog({
      type: "delete",
      id: state.draft.id,
      name,
      title: `Удалить профиль «${name}»?`,
      text: "Профиль будет удалён из сохранённых. Настройки сетевого адаптера при этом не изменятся.",
      confirmLabel: "Удалить",
      cancelLabel: "Отмена",
    });
  }

  async function deleteProfile(id, name) {
    try {
      await invoke("delete_profile", { id });
      const index = state.profiles.findIndex((profile) => profile.id === id);
      state.profiles = state.profiles.filter((profile) => profile.id !== id);

      if ((state.selectedId === id || state.isNew) && state.draft && (state.draft.id === id || state.isNew)) {
        if (state.profiles.length) {
          const nextIndex = Math.min(index < 0 ? 0 : index, state.profiles.length - 1);
          const next = state.profiles[nextIndex];
          state.selectedId = next.id;
          state.draft = draftFromProfile(next);
          state.isNew = false;
        } else {
          state.selectedId = null;
          state.draft = null;
          state.isNew = false;
        }
        state.dirty = false;
        state.errors = {};
      }

      refreshUI();
      showToast(`Профиль «${name}» удалён`, "success");
    } catch (error) {
      showToast(normalizeError(error), "error");
    }
  }

  function markDirty() {
    if (!state.draft) return;
    state.dirty = true;
    updateEditorMeta();
  }

  async function saveProfile({ silent = false } = {}) {
    if (!state.draft || state.saving || state.applying) return null;

    const errors = validateDraft(state.draft);
    if (Object.keys(errors).length) {
      state.errors = errors;
      state.view = "profiles";
      refreshUI();
      scrollToFirstError();
      if (!silent) showToast("Проверьте правильность заполнения полей", "error");
      return null;
    }

    state.errors = {};
    state.saving = true;
    updateEditorMeta();

    try {
      const saved = await invoke("save_profile", { profile: draftPayload() });
      upsertProfileLocal(saved);
      state.selectedId = saved.id;
      state.draft = draftFromProfile(saved);
      state.isNew = false;
      state.dirty = false;
      state.errors = {};
      state.saving = false;

      if (!silent) {
        refreshUI();
        showToast(`Профиль «${saved.name}» сохранён`, "success");
      }
      return saved;
    } catch (error) {
      state.saving = false;
      updateEditorMeta();
      showToast(normalizeError(error), "error");
      return null;
    }
  }

  function consumeOwnApply(profileId) {
    if (state.recentApply && state.recentApply.id === profileId) {
      state.recentApply = null;
      return true;
    }
    const external = Boolean(state.applyProgress && state.applyProgress.external);
    return !external && state.applyingId === profileId;
  }

  async function applyCurrentDraft() {
    if (!state.draft || state.applying || state.saving) return;

    if (state.isNew || state.dirty || !state.draft.id) {
      const saved = await saveProfile({ silent: true });
      if (!saved) return;
    }

    const profileId = state.draft.id;
    const profileName = state.draft.name;
    state.applying = true;
    state.applyingId = profileId;
    state.errors = {};
    resetApplyProgress(profileId, profileName, false);
    refreshUI();

    try {
      const result = await invoke("apply_profile", { id: profileId });
      const marker = { id: result.profileId || profileId, at: Date.now() };
      state.recentApply = marker;
      setTimeout(() => {
        if (state.recentApply === marker) state.recentApply = null;
      }, 4000);
      state.applying = false;
      state.applyingId = null;
      finishApplyProgress(
        result.profileId || profileId,
        result.profileName || profileName,
        true,
        result.message || "Профиль применён"
      );
      showToast(result.message || "Профиль применён", "success");
      refreshUI();
    } catch (error) {
      const message = normalizeError(error);
      state.applying = false;
      state.applyingId = null;
      finishApplyProgress(profileId, profileName, false, message);
      refreshUI();
      showToast(message, "error");
    }
  }

  // ---------------------------------------------------------------------------
  // Обновления приложения
  // ---------------------------------------------------------------------------

  function promptUpdateInstall(info) {
    const notesHtml = info.notes ? markdownToHtml(info.notes) : "";
    appendUpdateLog("available", `Предложено установить обновление ${info.version}.`);
    openDialog({
      type: "update",
      title: `Доступно обновление ${info.version}`,
      text: `Текущая версия: ${info.currentVersion}. Обновление будет скачано с GitHub, установлено автоматически, после чего приложение перезапустится.`,
      notesHtml,
      confirmLabel: "Обновить",
      cancelLabel: "Позже",
      onConfirm: () => startUpdateInstall(),
    });
  }

  async function checkForUpdates({ silent = false, autoPrompt = false } = {}) {
    if (state.updateChecking || state.updateInstalling) return null;
    state.updateChecking = true;
    appendUpdateLog("info", silent ? "Автоматическая проверка обновлений…" : "Проверка обновлений…");
    if (!silent) {
      state.updateStatus = "";
      state.updateStatusKind = "";
      if (state.view === "settings") refreshUI();
    }

    try {
      const info = await invoke("check_update");
      state.updateChecking = false;
      if (info) {
        state.updateInfo = info;
        state.updateStatus = `Доступно обновление ${info.version}.`;
        state.updateStatusKind = "available";
        appendUpdateLog(
          "available",
          `Найдено обновление ${info.version}: текущая версия ${info.currentVersion || state.version}.`
        );
        if (state.view === "settings") refreshUI();
        if ((autoPrompt || !silent) && !state.dialog) promptUpdateInstall(info);
      } else {
        state.updateInfo = null;
        state.updateStatus = "Установлена последняя версия.";
        state.updateStatusKind = "ok";
        appendUpdateLog("success", `Установлена последняя версия (${state.version}).`);
        if (state.view === "settings") refreshUI();
        if (!silent) showToast("Установлена последняя версия IPCHM", "success");
      }
      return info;
    } catch (error) {
      state.updateChecking = false;
      const message = normalizeError(error);
      appendUpdateLog("error", message);
      if (silent) {
        console.warn("Не удалось проверить обновления:", message);
        if (state.view === "settings") refreshUI();
      } else {
        state.updateStatus = message;
        state.updateStatusKind = "error";
        if (state.view === "settings") refreshUI();
        showToast(message, "error");
      }
      return null;
    }
  }

  async function startUpdateInstall() {
    if (state.updateInstalling || state.updateChecking) return;
    if (!state.updateInfo) {
      const info = await checkForUpdates({ silent: true });
      if (!info) return;
    }

    const version = state.updateInfo ? state.updateInfo.version : "";
    state.updateInstalling = true;
    state.updateProgress = { stage: "downloading", downloaded: 0, total: null };
    state.updateLogStages = {};
    state.updateStatus = "";
    state.updateStatusKind = "";
    appendUpdateLog(
      "info",
      `Подтверждена установка обновления ${version || "новой версии"}. Запрос загрузки с GitHub…`
    );
    if (state.view === "settings") refreshUI();
    else showToast(`Началась установка обновления ${version}…`, "info");

    try {
      await invoke("install_update");
      state.updateInstalling = false;
      state.updateInfo = null;
      state.updateStatus = "Обновление установлено. Перезапустите приложение.";
      state.updateStatusKind = "ok";
      appendUpdateLog(
        "success",
        `Обновление ${version || ""} установлено. Приложение готово к перезапуску.`.replace(/\s+/g, " ")
      );
      if (state.view === "settings") refreshUI();
    } catch (error) {
      state.updateInstalling = false;
      const message = normalizeError(error);
      state.updateStatus = message;
      state.updateStatusKind = "error";
      appendUpdateLog("error", `Ошибка обновления${version ? ` ${version}` : ""}: ${message}`);
      if (state.view === "settings") refreshUI();
      showToast(message, "error");
    }
  }

  function onUpdateProgress(progress) {
    const payload = progress || {};
    const stage = payload.stage || "downloading";
    const downloaded = Number(payload.downloaded) || 0;
    const total = payload.total == null ? null : Number(payload.total);
    state.updateInstalling = true;
    state.updateProgress = { stage, downloaded, total };

    const stages = state.updateLogStages || (state.updateLogStages = {});
    if (stage === "downloading") {
      if (!stages.downloadStarted) {
        stages.downloadStarted = true;
        appendUpdateLog("info", "Начата загрузка файла обновления с GitHub…");
      }
      if (total && total > 0 && !stages.downloadSize) {
        stages.downloadSize = true;
        appendUpdateLog("info", `Размер файла обновления: ${formatBytes(total)}.`);
      }
    } else if (stage === "installing" && !stages.installing) {
      stages.installing = true;
      appendUpdateLog(
        "info",
        `Загрузка завершена (${formatBytes(downloaded)}). Проверка подписи и подготовка установки…`
      );
      appendUpdateLog(
        "info",
        "Запуск установщика обновления. Приложение закроется и перезапустится автоматически."
      );
    }

    updateUpdateProgressDom();
  }

  // ---------------------------------------------------------------------------
  // Загрузка данных и синхронизация
  // ---------------------------------------------------------------------------

  async function refreshAdapters({ showLoading = false, renderAfter = false } = {}) {
    if (state.adaptersRefreshing) return;
    state.adaptersRefreshing = true;
    if (showLoading || !state.adapters.length) {
      state.adaptersLoading = true;
      state.adaptersError = "";
      if (renderAfter) refreshUI();
    } else if (renderAfter) {
      refreshUI();
    }

    try {
      const list = await invoke("get_adapters");
      state.adapters = Array.isArray(list) ? list : [];
      state.adaptersError = "";
    } catch (error) {
      state.adaptersError = normalizeError(error);
    }

    state.adaptersRefreshing = false;
    state.adaptersLoading = false;
    if (renderAfter || state.view === "adapters") refreshUI();
  }

  async function syncFromBackend() {
    const [snapshotResult, adaptersResult] = await Promise.allSettled([
      invokeWhenReady("get_state"),
      invoke("get_adapters"),
    ]);

    if (snapshotResult.status === "fulfilled") {
      applySnapshot(snapshotResult.value, true);
    }
    if (adaptersResult.status === "fulfilled") {
      state.adapters = Array.isArray(adaptersResult.value) ? adaptersResult.value : [];
      state.adaptersError = "";
    } else {
      state.adaptersError = normalizeError(adaptersResult.reason);
    }
    state.adaptersLoading = false;
    state.adaptersRefreshing = false;
    refreshUI();
  }

  async function onProfileApplied(result) {
    const profileId = result.profileId || "";
    const own = consumeOwnApply(profileId);
    const progress = state.applyProgress;
    if (progress && progress.profileId === profileId && progress.status !== "error") {
      if (progress.status === "running") {
        recordApplyProgress({
          profileId,
          profileName: result.profileName || progress.profileName,
          stage: "done",
          message: result.message || "Профиль применён",
        });
      }
      scheduleApplyProgressClear();
    }
    if (progress && progress.external && progress.profileId === profileId) {
      state.applying = false;
      state.applyingId = null;
    }
    try {
      await syncFromBackend();
    } catch (error) {
      console.error(error);
    }
    if (!own && !document.hidden) {
      showToast(result.message || "Профиль применён", "success");
    }
  }

  async function onMainShown() {
    if (state.loading) return;
    try {
      await syncFromBackend();
      if (state.hotkeyWarning && state.view !== "settings") {
        // Предупреждение остаётся доступным в «Параметрах», не перебиваем его тостами.
      }
    } catch (error) {
      console.error(error);
    }
  }

  async function loadInitial() {
    state.loading = true;
    refreshUI();

    const [snapshotResult, adaptersResult] = await Promise.allSettled([
      invokeWhenReady("get_state"),
      invoke("get_adapters"),
    ]);

    if (snapshotResult.status === "fulfilled") {
      applySnapshot(snapshotResult.value, false);
    } else {
      state.fatalError = normalizeError(snapshotResult.reason);
    }

    if (adaptersResult.status === "fulfilled") {
      state.adapters = Array.isArray(adaptersResult.value) ? adaptersResult.value : [];
      state.adaptersError = "";
    } else {
      state.adaptersError = normalizeError(adaptersResult.reason);
    }

    state.adaptersLoading = false;
    state.adaptersRefreshing = false;
    state.loading = false;
    if (!state.fatalError) recordVersionChange();
    refreshUI();

    if (state.hotkeyWarning) {
      showToast(state.hotkeyWarning, "info", 9000);
    }
  }

  // ---------------------------------------------------------------------------
  // Горячая клавиша
  // ---------------------------------------------------------------------------

  function startRecordingHotkey() {
    if (state.hotkeySaving) return;
    state.recordingHotkey = true;
    state.hotkeyError = "";
    refreshUI();
  }

  function cancelRecordingHotkey() {
    state.recordingHotkey = false;
    state.hotkeyError = "";
    refreshUI();
  }

  function keyFromCode(code) {
    const letter = /^Key([A-Z])$/.exec(code);
    if (letter) return letter[1];
    const digit = /^Digit(\d)$/.exec(code);
    if (digit) return digit[1];
    if (code === "Space") return "Space";
    if (/^F([1-9]|1[0-2])$/.test(code)) return code;
    return null;
  }

  async function commitHotkey(accelerator) {
    if (state.hotkeySaving) return;
    state.recordingHotkey = false;
    state.hotkeySaving = true;
    state.hotkeyError = "";
    refreshUI();

    try {
      const normalized = await invoke("set_hotkey", { hotkey: accelerator });
      state.settings.hotkey = normalized;
      state.hotkeyWarning = null;
      state.hotkeySaving = false;
      refreshUI();
      showToast(`Горячая клавиша изменена: ${prettyHotkey(normalized)}`, "success");
    } catch (error) {
      state.hotkeySaving = false;
      state.hotkeyError = normalizeError(error);
      refreshUI();
    }
  }

  function onHotkeyRecordKeydown(event) {
    if (!state.recordingHotkey) return;
    event.preventDefault();
    event.stopPropagation();

    if (event.key === "Escape") {
      cancelRecordingHotkey();
      return;
    }

    if (["Control", "Alt", "Shift", "Meta", "OS", "AltGraph"].includes(event.key)) return;

    if (event.metaKey) {
      state.hotkeyError = "Клавиша Windows не поддерживается в сочетаниях. Используйте Ctrl, Alt или Shift.";
      refreshUI();
      return;
    }

    const key = keyFromCode(event.code);
    if (!key) {
      state.hotkeyError = "Эта клавиша не поддерживается. Используйте букву, цифру, Space или F1–F12.";
      refreshUI();
      return;
    }

    const modifiers = [];
    if (event.ctrlKey) modifiers.push("Ctrl");
    if (event.altKey) modifiers.push("Alt");
    if (event.shiftKey) modifiers.push("Shift");

    if (!modifiers.length) {
      state.hotkeyError = "Добавьте хотя бы один модификатор: Ctrl, Alt или Shift.";
      refreshUI();
      return;
    }

    const accelerator = [...modifiers, key].join("+");
    commitHotkey(accelerator);
  }

  // ---------------------------------------------------------------------------
  // События интерфейса
  // ---------------------------------------------------------------------------

  function setView(view) {
    if (state.view === view) return;
    if (state.recordingHotkey) {
      state.recordingHotkey = false;
      state.hotkeyError = "";
    }
    state.view = view;
    refreshUI();

    if (view === "adapters") {
      refreshAdapters({ renderAfter: true });
    }
  }

  async function openSpotlight() {
    try {
      await invoke("open_spotlight");
    } catch (error) {
      showToast(normalizeError(error), "error");
    }
  }

  function handleViewClick(event) {
    const trigger = event.target.closest("[data-action]");
    if (!trigger) return;
    const action = trigger.dataset.action;

    switch (action) {
      case "new-profile":
        requestNewProfile();
        break;
      case "select-profile":
        if (trigger.dataset.id) requestSelectProfile(trigger.dataset.id);
        break;
      case "delete-profile":
        requestDeleteProfile();
        break;
      case "save-profile":
        saveProfile();
        break;
      case "apply-profile":
        applyCurrentDraft();
        break;
      case "set-ip-mode": {
        if (!state.draft || state.saving || state.applying) break;
        const mode = trigger.dataset.mode === "static" ? "static" : "dhcp";
        if (state.draft.ipMode === mode) break;
        state.draft.ipMode = mode;
        delete state.errors.ipAddress;
        delete state.errors.subnetMask;
        delete state.errors.gateway;
        state.dirty = true;
        rerenderEditorPanel();
        break;
      }
      case "set-dns-mode": {
        if (!state.draft || state.saving || state.applying) break;
        const mode = trigger.dataset.mode === "manual" ? "manual" : "auto";
        if (state.draft.dnsMode === mode) break;
        state.draft.dnsMode = mode;
        delete state.errors.dnsPrimary;
        delete state.errors.dnsSecondary;
        state.dirty = true;
        rerenderEditorPanel();
        break;
      }
      case "refresh-adapters":
        refreshAdapters({ showLoading: true, renderAfter: true });
        break;
      case "reload-app":
        window.location.reload();
        break;
      case "start-record-hotkey":
        startRecordingHotkey();
        break;
      case "cancel-record-hotkey":
        cancelRecordingHotkey();
        break;
      case "reset-hotkey":
        commitHotkey(DEFAULT_HOTKEY);
        break;
      case "test-hotkey":
        openSpotlight();
        break;
      case "check-updates":
        checkForUpdates({ silent: false });
        break;
      case "install-update":
        if (state.updateInfo) promptUpdateInstall(state.updateInfo);
        else checkForUpdates({ silent: false });
        break;
      case "clear-update-log":
        state.updateLog = [];
        state.updateLogStages = {};
        saveUpdateLog();
        updateUpdateLogDom();
        refreshUI();
        break;
      case "dismiss-apply-progress":
        if (state.applyProgress && state.applyProgress.status !== "running") {
          clearApplyProgressTimer();
          state.applyProgress = null;
          refreshUI();
        }
        break;
      case "hide-to-tray":
        invoke("hide_to_tray").catch((error) => showToast(normalizeError(error), "error"));
        break;
      case "quit-app":
        invoke("quit_app").catch((error) => showToast(normalizeError(error), "error"));
        break;
      default:
        break;
    }
  }

  function handleViewInput(event) {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    if (target.id === "profile-search") {
      state.search = target.value;
      const list = document.getElementById("profile-list");
      if (list) list.innerHTML = profileListHtml();
      return;
    }

    const field = target.dataset.field;
    if (!field || !state.draft || !(field in state.draft) || target.id === "f-adapter") return;

    state.draft[field] = target.value;

    if (state.errors[field]) {
      clearFieldError(field);
    }

    if (field === "name" && !state.isNew) {
      const title = document.getElementById("editor-title");
      if (title) title.textContent = state.draft.name.trim() || "Настройки профиля";
    }

    markDirty();
  }

  function handleViewChange(event) {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.id !== "f-adapter" || !state.draft) return;

    const value = target.value || "";
    const adapter = state.adapters.find((item) => item.id === value);
    state.draft.adapterId = value;
    state.draft.adapterName = adapter ? adapter.name || "" : "";
    delete state.errors.adapterId;
    state.dirty = true;
    rerenderEditorPanel();
  }

  function handleModalClick(event) {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest("[data-dialog-confirm]")) {
      confirmDialog();
      return;
    }
    if (target.closest("[data-dialog-cancel]") || target.dataset.modalBackdrop === "true") {
      cancelDialog();
    }
  }

  function handleGlobalKeydown(event) {
    if (state.recordingHotkey) {
      onHotkeyRecordKeydown(event);
      return;
    }

    if (event.key === "Escape" && state.dialog) {
      event.preventDefault();
      cancelDialog();
      return;
    }

    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") {
      if (state.view === "profiles" && state.draft && !state.saving && !state.applying) {
        event.preventDefault();
        saveProfile();
      }
    }
  }

  function handleWindowBlur() {
    if (state.recordingHotkey) {
      state.recordingHotkey = false;
      state.hotkeyError = "";
      refreshUI();
    }
  }

  let maximizeTimer = null;

  function setMaximizeIcon(isMaximized) {
    const button = document.getElementById("win-max");
    const iconEl = document.getElementById("win-max-icon");
    if (!button || !iconEl) return;
    button.title = isMaximized ? "Восстановить" : "Развернуть";
    button.setAttribute("aria-label", isMaximized ? "Восстановить окно" : "Развернуть окно");
    iconEl.innerHTML = isMaximized
      ? '<rect x="3" y="5.2" width="8" height="8" rx="1" /><path d="M5.3 5.2V3.2h7.5V10.7h-2" />'
      : '<rect x="3.2" y="3.2" width="9.6" height="9.6" rx="1.2" />';
  }

  async function updateMaximizeIcon() {
    try {
      const isMaximized = await invoke("is_main_maximized");
      setMaximizeIcon(Boolean(isMaximized));
    } catch {
      // Игнорируем: состояние кнопки не критично.
    }
  }

  async function toggleMaximize() {
    try {
      const isMaximized = await invoke("toggle_maximize");
      setMaximizeIcon(Boolean(isMaximized));
    } catch (error) {
      showToast(normalizeError(error), "error");
    }
  }

  function bindStaticEvents() {
    document.querySelector(".nav-rail").addEventListener("click", (event) => {
      const target = event.target instanceof HTMLElement ? event.target.closest(".nav-item") : null;
      if (target && target.dataset.view) setView(target.dataset.view);
    });

    const navSpotlight = document.getElementById("nav-open-spotlight");
    if (navSpotlight) navSpotlight.addEventListener("click", openSpotlight);
    const titleSpotlight = document.getElementById("title-spotlight-btn");
    if (titleSpotlight) titleSpotlight.addEventListener("click", openSpotlight);

    const minButton = document.getElementById("win-min");
    if (minButton) {
      minButton.addEventListener("click", () => {
        invoke("hide_to_tray").catch((error) => showToast(normalizeError(error), "error"));
      });
    }
    const closeButton = document.getElementById("win-close");
    if (closeButton) {
      closeButton.addEventListener("click", () => {
        invoke("hide_to_tray").catch((error) => showToast(normalizeError(error), "error"));
      });
    }
    const maxButton = document.getElementById("win-max");
    if (maxButton) maxButton.addEventListener("click", toggleMaximize);

    const viewRoot = document.getElementById("view-root");
    viewRoot.addEventListener("click", handleViewClick);
    viewRoot.addEventListener("input", handleViewInput);
    viewRoot.addEventListener("change", handleViewChange);

    const modalRoot = document.getElementById("modal-root");
    modalRoot.addEventListener("click", handleModalClick);

    window.addEventListener("keydown", handleGlobalKeydown, true);
    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("resize", () => {
      clearTimeout(maximizeTimer);
      maximizeTimer = setTimeout(updateMaximizeIcon, 90);
    });
    window.addEventListener("dragover", (event) => event.preventDefault());
    window.addEventListener("drop", (event) => event.preventDefault());
  }

  async function init() {
    state.updateLog = loadUpdateLog();
    bindStaticEvents();
    renderChrome();
    renderView();

    try {
      await Promise.all([
        listen("profile-applied", (event) => onProfileApplied(event.payload || {})),
        listen("apply-progress", (event) => onApplyProgress(event.payload || {})),
        listen("main-shown", () => onMainShown()),
        listen("update-progress", (event) => onUpdateProgress(event.payload || {})),
      ]);
    } catch (error) {
      console.error("Не удалось подписаться на события:", error);
    }

    await loadInitial();
    updateMaximizeIcon();

    // Автопроверка обновлений при запуске: ошибки не мешают работе приложения.
    setTimeout(() => {
      checkForUpdates({ silent: true, autoPrompt: true });
    }, 1200);

    // При возвращении фокуса в окно обновляем состояние адаптеров, не затрагивая черновик.
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && !state.loading && !state.recordingHotkey) {
        updateMaximizeIcon();
      }
    });
  }

  init().catch((error) => {
    console.error(error);
    state.loading = false;
    state.fatalError = normalizeError(error);
    refreshUI();
  });
})();
