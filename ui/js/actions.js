import { invoke, normalizeError } from "./core.js";
import { statusInfo } from "./format.js";
import {
  state,
  emptyDraft,
  draftFromProfile,
  draftPayload,
  upsertProfileLocal,
  validateDraft,
} from "./state.js";
import { refreshUI } from "./render.js";
import { updateEditorMeta, scrollToFirstError } from "./view-profiles.js";
import {
  resetApplyProgress,
  finishApplyProgress,
} from "./apply-progress.js";
import { openDialog, showToast } from "./dialogs.js";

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

  async function toggleAutostart() {
    if (state.autostartSaving) return;
    const next = !state.autostart;
    state.autostartSaving = true;
    refreshUI();

    try {
      const enabled = await invoke("set_autostart", { enabled: next });
      state.autostart = Boolean(enabled);
      state.autostartSaving = false;
      refreshUI();
      showToast(
        state.autostart
          ? "IPCHM будет запускаться при входе в Windows"
          : "Автозапуск при входе в Windows отключён",
        "success"
      );
    } catch (error) {
      state.autostartSaving = false;
      refreshUI();
      showToast(normalizeError(error), "error");
    }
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

export {
  doSelectProfile,
  requestSelectProfile,
  doCreateNewDraft,
  confirmDiscard,
  requestNewProfile,
  requestDeleteProfile,
  deleteProfile,
  markDirty,
  saveProfile,
  consumeOwnApply,
  toggleAutostart,
  applyCurrentDraft,
};
