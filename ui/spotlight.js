(() => {
  "use strict";

  const DEFAULT_HOTKEY = "Ctrl+Alt+Space";
  const tauri = window.__TAURI__;
  if (!tauri || !tauri.core || !tauri.event) return;

  const invoke = (cmd, args) => tauri.core.invoke(cmd, args);
  const listen = (event, handler) => tauri.event.listen(event, handler);

  const PATHS = {
    wifi: '<path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M1.42 9a16 16 0 0 1 21.16 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><circle cx="12" cy="20" r="1" fill="currentColor" stroke="none"/>',
    layers: '<path d="m12 3 8.5 4.7L12 12.4 3.5 7.7 12 3Z"/><path d="m3.5 12.2 8.5 4.7 8.5-4.7"/><path d="m3.5 16.6 8.5 4.7 8.5-4.7"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>',
    enter: '<path d="M20 5v6a2 2 0 0 1-2 2H5"/><path d="m9 9-4 4 4 4"/>',
    circleAlert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.2"/><path d="M12 16.4h.01"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8.2 12.3 2.6 2.6 5-5.4"/>',
    searchOff: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/><path d="M8.5 11h5"/>',
  };

  function icon(name) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || ""}</svg>`;
  }

  const ESCAPE_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);

  function normalizeError(error) {
    if (typeof error === "string") return error;
    if (error && typeof error.message === "string") return error.message;
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }

  const APPLY_STAGE_LABELS = {
    preparing: "Проверка профиля",
    uac: "Права администратора",
    applying: "Применение параметров",
    verifying: "Проверка подключения",
    rollback: "Откат изменений",
    done: "Готово",
  };

  function recordApplyStage(payload) {
    const stage = payload.stage || "applying";
    const message = String(payload.message || "").trim();
    if (stage === "done" || stage === "error") {
      S.applySteps.forEach((step) => {
        if (step.status === "running" || step.status === "warn") {
          step.status = stage === "done" ? "done" : "error";
        }
      });
      if (stage === "done" && S.applySteps.length) {
        const last = S.applySteps[S.applySteps.length - 1];
        if (last.stage !== "done") {
          S.applySteps.push({
            stage: "done",
            label: APPLY_STAGE_LABELS.done,
            status: "done",
            count: 1,
            message,
          });
        }
      }
      return;
    }
    const last = S.applySteps[S.applySteps.length - 1];
    if (last && last.stage === stage) {
      last.count = (last.count || 1) + 1;
      last.message = message || last.message;
    } else {
      S.applySteps.forEach((step) => {
        if (step.status === "running") {
          step.status = stage === "rollback" ? "error" : "done";
        }
      });
      S.applySteps.push({
        stage,
        label: APPLY_STAGE_LABELS[stage] || "Применение профиля",
        status: stage === "rollback" ? "warn" : "running",
        count: 1,
        message,
      });
    }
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
        if (lower === "space") return "Space";
        if (lower === "super" || lower === "meta" || lower === "win") return "Win";
        return part.length === 1 ? part.toUpperCase() : part;
      });
  }

  function renderHotkey() {
    const el = document.getElementById("spot-hotkey");
    if (!el) return;
    el.innerHTML = hotkeyParts(S.hotkey)
      .map((part, index) => `${index > 0 ? '<span class="plus">+</span>' : ""}<span class="keycap">${esc(part)}</span>`)
      .join("");
  }

  function parseIpv4(value) {
    const parts = String(value || "").trim().split(".");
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

  function maskToPrefix(mask) {
    const value = parseIpv4(mask);
    if (value === null) return "";
    let count = 0;
    let x = value;
    while (x) {
      count += x & 1;
      x >>>= 1;
    }
    return String(count);
  }

  function modeTag(profile) {
    return profile.ipMode === "static" ? "Статический IP" : "DHCP";
  }

  function metaHtml(profile) {
    const parts = [];
    if (profile.adapterName) parts.push(`<span>${esc(profile.adapterName)}</span>`);
    else parts.push('<span class="meta-warn">Адаптер не выбран</span>');

    if (profile.ipMode === "static") {
      const ip = profile.ipAddress || "IP не указан";
      const prefix = maskToPrefix(profile.subnetMask);
      parts.push(`<span>${esc(prefix ? `${ip}/${prefix}` : ip)}</span>`);
    } else {
      parts.push("<span>Автоматически (DHCP)</span>");
    }

    if (profile.dnsMode === "manual" && profile.dnsPrimary) {
      parts.push(`<span>DNS ${esc(profile.dnsPrimary)}</span>`);
    }

    return parts.join('<span class="sep">·</span>');
  }

  const input = document.getElementById("spot-search-input");
  const content = document.getElementById("spot-content");
  const statusEl = document.getElementById("spot-status");
  const countEl = document.getElementById("spot-count");
  const shell = document.getElementById("spotlight-shell");

  const S = {
    profiles: [],
    hotkey: DEFAULT_HOTKEY,
    query: "",
    selected: 0,
    filtered: [],
    applying: false,
    applyingId: null,
    applySteps: [],
    applyStage: "",
    applyStartedAt: 0,
    elapsedTimer: null,
    status: null,
    openToken: 0,
    hideTimer: null,
    blurTimer: null,
  };

  function formatElapsed(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    if (total < 60) return `${total} с`;
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    return rest ? `${minutes} мин ${rest} с` : `${minutes} мин`;
  }

  function spotlightElapsedText() {
    if (!S.applying || !S.status || S.status.kind !== "info" || !S.applyStartedAt) return "";
    const prefix =
      S.applyStage === "uac" ? "Ожидание подтверждения UAC" : "Выполняется в фоне";
    return `${prefix} · ${formatElapsed((Date.now() - S.applyStartedAt) / 1000)}`;
  }

  function updateSpotlightElapsed() {
    if (!statusEl) return;
    const el = statusEl.querySelector(".spot-status-elapsed");
    if (!el) return;
    const text = spotlightElapsedText();
    if (el.textContent !== text) el.textContent = text;
    el.hidden = !text;
  }

  function syncSpotlightElapsedTimer() {
    const active = Boolean(S.applying && S.status && S.status.kind === "info");
    if (active && !S.elapsedTimer) {
      S.elapsedTimer = setInterval(updateSpotlightElapsed, 1000);
    } else if (!active && S.elapsedTimer) {
      clearInterval(S.elapsedTimer);
      S.elapsedTimer = null;
    }
    updateSpotlightElapsed();
  }

  function pluralProfiles(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return "профиль";
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "профиля";
    return "профилей";
  }

  function applyFilter() {
    const query = S.query.trim().toLowerCase();
    if (!query) {
      S.filtered = [...S.profiles];
    } else {
      S.filtered = S.profiles.filter((profile) => {
        const haystack = [
          profile.name,
          profile.adapterName,
          profile.ipAddress,
          profile.subnetMask,
          profile.gateway,
          profile.dnsPrimary,
          profile.dnsSecondary,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(query);
      });
    }

    if (S.selected >= S.filtered.length) S.selected = Math.max(0, S.filtered.length - 1);
    if (S.selected < 0) S.selected = 0;
  }

  function itemHtml(profile, index) {
    const selected = index === S.selected;
    const applying = S.applying && S.applyingId === profile.id;
    const side = applying
      ? '<span class="spinner"></span>'
      : `<span class="spot-enter-hint">${icon("enter")}</span>`;
    return `
      <button class="spot-item ${selected ? "selected" : ""} ${applying ? "applying" : ""}" type="button" role="option" aria-selected="${selected}" data-spot-index="${index}" ${S.applying ? "disabled" : ""}>
        <span class="spot-item-icon">${icon("wifi")}</span>
        <span class="spot-item-main">
          <span class="spot-item-name">${esc(profile.name)}</span>
          <span class="spot-item-meta">${metaHtml(profile)}</span>
        </span>
        <span class="spot-item-side">
          <span class="spot-mode-tag">${modeTag(profile)}</span>
          ${side}
        </span>
      </button>`;
  }

  function renderEmptyListHtml() {
    if (!S.profiles.length) {
      return `
        <div class="spot-empty">
          <div class="spot-empty-icon">${icon("layers")}</div>
          <h3>Профилей пока нет</h3>
          <p>Откройте IPCHM, создайте профиль сети и сохраните его. После этого он появится здесь для быстрого переключения.</p>
        </div>`;
    }
    return `
      <div class="spot-empty">
        <div class="spot-empty-icon">${icon("searchOff")}</div>
        <h3>Ничего не найдено</h3>
        <p>По запросу «${esc(S.query.trim())}» профилей нет. Измените запрос или очистите строку поиска.</p>
      </div>`;
  }

  function renderStatus() {
    if (!statusEl) return;
    if (!S.status) {
      statusEl.className = "spot-status";
      statusEl.innerHTML = "";
      delete statusEl.dataset.kind;
      syncSpotlightElapsedTimer();
      return;
    }
    const kind = S.status.kind === "success" || S.status.kind === "error" ? S.status.kind : "info";
    const statusClass = `spot-status show ${kind}`;
    if (statusEl.dataset.kind !== kind || !statusEl.firstElementChild) {
      statusEl.dataset.kind = kind;
      if (kind === "info") {
        statusEl.innerHTML =
          '<span class="spinner"></span><span class="spot-status-body"><span class="spot-status-text"></span><span class="spot-status-elapsed" aria-hidden="true"></span></span>';
      } else {
        statusEl.innerHTML = `${icon(kind === "success" ? "checkCircle" : "circleAlert")}<span class="spot-status-text"></span>`;
      }
    }
    if (statusEl.className !== statusClass) statusEl.className = statusClass;

    const textEl = statusEl.querySelector(".spot-status-text");
    const text = S.status.text || "";
    if (textEl && textEl.textContent !== text) textEl.textContent = text;

    if (kind === "info") {
      const body = statusEl.querySelector(".spot-status-body");
      let stepsEl = statusEl.querySelector(".spot-status-steps");
      if (!S.applySteps.length) {
        if (stepsEl) stepsEl.remove();
      } else if (body) {
        if (!stepsEl) {
          stepsEl = document.createElement("span");
          stepsEl.className = "spot-status-steps";
          body.appendChild(stepsEl);
        }
        const stepsHtml = S.applySteps
          .map((step) => {
            const count = step.count > 1 ? ` ×${step.count}` : "";
            const detail = step.message ? ` title="${esc(step.message)}"` : "";
            return `<span class="spot-status-step ${esc(step.status)}"${detail}>${esc(step.label)}${count}</span>`;
          })
          .join("");
        if (stepsEl.innerHTML !== stepsHtml) stepsEl.innerHTML = stepsHtml;
      }
    }
    syncSpotlightElapsedTimer();
  }

  function renderResults() {
    applyFilter();
    const total = S.profiles.length;
    const shown = S.filtered.length;
    const hasQuery = Boolean(S.query.trim());

    if (countEl) {
      if (!total) countEl.textContent = "";
      else if (hasQuery) countEl.textContent = `${shown} из ${total}`;
      else countEl.textContent = `${total} ${pluralProfiles(total)}`;
    }

    if (!shown) {
      content.innerHTML = renderEmptyListHtml();
    } else {
      content.innerHTML = `<div class="spot-list" id="spot-list" role="listbox" aria-label="Профили сети">${S.filtered
        .map((profile, index) => itemHtml(profile, index))
        .join("")}</div>`;
    }
    renderStatus();
  }

  function updateSelection(scrollIntoView) {
    const list = document.getElementById("spot-list");
    if (!list) return;
    list.querySelectorAll(".spot-item").forEach((element, index) => {
      const selected = index === S.selected;
      element.classList.toggle("selected", selected);
      element.setAttribute("aria-selected", String(selected));
      if (selected && scrollIntoView) element.scrollIntoView({ block: "nearest" });
    });
  }

  function focusInput() {
    try {
      window.focus();
    } catch {
      // Игнорируем.
    }
    requestAnimationFrame(() => {
      if (!input || S.applying) return;
      try {
        input.focus({ preventScroll: true });
      } catch {
        input.focus();
      }
    });
    setTimeout(() => {
      if (!S.applying && document.hasFocus() && document.activeElement !== input) {
        try {
          input.focus({ preventScroll: true });
        } catch {
          // Игнорируем.
        }
      }
    }, 50);
  }

  async function openOverlay() {
    clearTimeout(S.hideTimer);
    const token = ++S.openToken;

    S.applying = false;
    S.applyingId = null;
    S.applySteps = [];
    S.applyStage = "";
    S.applyStartedAt = 0;
    S.status = null;
    S.query = "";
    S.selected = 0;
    input.value = "";
    input.disabled = false;
    if (shell) shell.classList.remove("is-success");
    renderStatus();
    renderResults();
    focusInput();

    try {
      const snapshot = await invoke("get_state");
      if (token !== S.openToken) return;
      S.profiles = Array.isArray(snapshot.profiles) ? snapshot.profiles : [];
      S.hotkey = (snapshot.settings && snapshot.settings.hotkey) || DEFAULT_HOTKEY;
    } catch (error) {
      if (token !== S.openToken) return;
      S.profiles = [];
      S.status = { kind: "error", text: `Не удалось загрузить профили: ${normalizeError(error)}` };
    }

    if (token !== S.openToken) return;
    S.selected = 0;
    renderHotkey();
    renderResults();
    focusInput();
  }

  function hideOverlay() {
    clearTimeout(S.hideTimer);
    S.openToken += 1;
    S.applying = false;
    S.applyingId = null;
    S.applySteps = [];
    S.applyStage = "";
    S.applyStartedAt = 0;
    syncSpotlightElapsedTimer();
    if (input) input.blur();
    invoke("hide_spotlight").catch(() => {});
  }

  function onApplyProgress(progress) {
    if (!S.applying) return;
    const payload = progress || {};
    if (payload.profileId && S.applyingId && payload.profileId !== S.applyingId) return;
    if (payload.stage) S.applyStage = payload.stage;
    recordApplyStage(payload);
    if (payload.message) {
      S.status = {
        kind: payload.stage === "error" ? "error" : "info",
        text: payload.message,
      };
    }
    renderStatus();
  }

  async function applyProfile(profile) {
    if (S.applying || !profile) return;
    clearTimeout(S.hideTimer);
    S.applying = true;
    S.applyingId = profile.id;
    S.applySteps = [];
    S.applyStage = "preparing";
    S.applyStartedAt = Date.now();
    S.status = {
      kind: "info",
      text: `Применяем профиль «${profile.name}»… Если появится запрос UAC, подтвердите его.`,
    };
    input.disabled = true;
    renderResults();

    try {
      const result = await invoke("apply_profile", { id: profile.id });
      S.applying = false;
      S.applyingId = null;
      S.applySteps = [];
      S.applyStage = "";
      S.applyStartedAt = 0;
      input.disabled = false;
      S.status = { kind: "success", text: result.message || `Профиль «${profile.name}» применён` };
      renderResults();
      clearTimeout(S.hideTimer);
      S.hideTimer = setTimeout(() => {
        hideOverlay();
      }, 1050);
    } catch (error) {
      S.applying = false;
      S.applyingId = null;
      S.applySteps = [];
      S.applyStage = "";
      S.applyStartedAt = 0;
      input.disabled = false;
      S.status = { kind: "error", text: normalizeError(error) };
      renderResults();
      focusInput();
    }
  }

  input.addEventListener("input", () => {
    S.query = input.value;
    S.selected = 0;
    if (S.status && S.status.kind === "error") S.status = null;
    renderResults();
  });

  content.addEventListener("click", (event) => {
    if (S.applying) return;
    const target = event.target instanceof HTMLElement ? event.target.closest(".spot-item") : null;
    if (!target) return;
    const index = Number(target.dataset.spotIndex);
    if (!Number.isInteger(index)) return;
    const profile = S.filtered[index];
    if (profile) applyProfile(profile);
  });

  content.addEventListener("mousemove", (event) => {
    if (S.applying) return;
    const target = event.target instanceof HTMLElement ? event.target.closest(".spot-item") : null;
    if (!target) return;
    const index = Number(target.dataset.spotIndex);
    if (Number.isInteger(index) && index !== S.selected) {
      S.selected = index;
      updateSelection(false);
    }
  });

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      if (!S.applying) hideOverlay();
      return;
    }

    if (S.applying) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter") {
        event.preventDefault();
      }
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (S.filtered.length) {
        S.selected = (S.selected + 1) % S.filtered.length;
        updateSelection(true);
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (S.filtered.length) {
        S.selected = (S.selected - 1 + S.filtered.length) % S.filtered.length;
        updateSelection(true);
      }
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      const profile = S.filtered[S.selected];
      if (profile) applyProfile(profile);
      return;
    }

    if (event.key === "Tab") {
      event.preventDefault();
      input.focus();
    }
  });

  window.addEventListener("blur", () => {
    clearTimeout(S.blurTimer);
    S.blurTimer = setTimeout(() => {
      if (S.applying) return;
      if (document.hasFocus()) return;
      hideOverlay();
    }, 110);
  });

  window.addEventListener("focus", () => {
    clearTimeout(S.blurTimer);
    if (!S.applying) focusInput();
  });

  async function init() {
    renderHotkey();
    try {
      await Promise.all([
        listen("spotlight-opened", () => {
          openOverlay();
        }),
        listen("apply-progress", (event) => onApplyProgress(event.payload || {})),
      ]);
    } catch (error) {
      console.error("Не удалось подписаться на события Spotlight:", error);
    }

    // Предзагрузка, чтобы список был готов к первому вызову.
    try {
      const snapshot = await invoke("get_state");
      S.profiles = Array.isArray(snapshot.profiles) ? snapshot.profiles : [];
      S.hotkey = (snapshot.settings && snapshot.settings.hotkey) || DEFAULT_HOTKEY;
    } catch {
      // Данные всё равно загрузятся при открытии оверлея.
    }
    renderHotkey();
    renderResults();

    // Если окно уже показано (например, событие пришло до загрузки страницы).
    if (document.hasFocus()) openOverlay();
  }

  init();
})();
