import { esc, setHtmlIfChanged } from "./core.js";
import { icon } from "./icons.js";
import { formatElapsed } from "./format.js";
import { state } from "./state.js";
import { refreshUI } from "./render.js";
import { updateEditorMeta } from "./view-profiles.js";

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

export {
  clearApplyProgressTimer,
  resetApplyProgress,
  scheduleApplyProgressClear,
  recordApplyProgress,
  finishApplyProgress,
  applyProgressHtml,
  updateApplyProgressDom,
  onApplyProgress,
  syncApplyProgressElapsedTimer,
};
