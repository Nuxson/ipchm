import { invoke, normalizeError } from "./core.js";
import { formatBytes } from "./format.js";
import { markdownToHtml } from "./markdown.js";
import { state } from "./state.js";
import { appendUpdateLog } from "./update-log.js";
import { refreshUI } from "./render.js";
import { openDialog, showToast } from "./dialogs.js";
import { updateUpdateProgressDom } from "./view-settings.js";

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

export {
  promptUpdateInstall,
  checkForUpdates,
  startUpdateInstall,
  onUpdateProgress,
};
