import {
  invoke,
  invokeWhenReady,
  normalizeError,
} from "./core.js";
import {
  state,
  applySnapshot,
} from "./state.js";
import { refreshUI } from "./render.js";
import { showToast } from "./dialogs.js";
import { recordVersionChange } from "./update-log.js";
import {
  recordApplyProgress,
  scheduleApplyProgressClear,
} from "./apply-progress.js";
import { consumeOwnApply } from "./actions.js";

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

export {
  refreshAdapters,
  syncFromBackend,
  onProfileApplied,
  onMainShown,
  loadInitial,
};
