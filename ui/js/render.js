import { esc } from "./core.js";
import { icon } from "./icons.js";
import { prettyHotkey, renderKeys } from "./format.js";
import { state } from "./state.js";
import {
  loadingViewHtml,
  profilesViewHtml,
  updateEditorMeta,
} from "./view-profiles.js";
import { adaptersViewHtml } from "./view-adapters.js";
import { settingsViewHtml } from "./view-settings.js";
import { syncApplyProgressElapsedTimer } from "./apply-progress.js";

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

export {
  renderChrome,
  renderView,
  refreshUI,
};
