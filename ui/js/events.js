import {
  DEFAULT_HOTKEY,
  invoke,
  listen,
  normalizeError,
} from "./core.js";
import { state } from "./state.js";
import { renderChrome, renderView, refreshUI } from "./render.js";
import {
  profileListHtml,
  rerenderEditorPanel,
  clearFieldError,
} from "./view-profiles.js";
import {
  refreshAdapters,
  onProfileApplied,
  onMainShown,
  loadInitial,
} from "./sync.js";
import {
  loadUpdateLog,
  saveUpdateLog,
  updateUpdateLogDom,
} from "./update-log.js";
import { clearApplyProgressTimer, onApplyProgress } from "./apply-progress.js";
import {
  requestNewProfile,
  requestSelectProfile,
  requestDeleteProfile,
  saveProfile,
  applyCurrentDraft,
  toggleAutostart,
  markDirty,
} from "./actions.js";
import { cancelDialog, confirmDialog, showToast } from "./dialogs.js";
import {
  startRecordingHotkey,
  cancelRecordingHotkey,
  commitHotkey,
  onHotkeyRecordKeydown,
} from "./hotkey.js";
import {
  checkForUpdates,
  promptUpdateInstall,
  onUpdateProgress,
} from "./updates.js";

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
      case "toggle-autostart":
        toggleAutostart();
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

export {
  init,
};
