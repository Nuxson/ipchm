import { DEFAULT_HOTKEY, esc } from "./core.js";
import { icon } from "./icons.js";
import { renderKeys, formatBytes } from "./format.js";
import { markdownToHtml } from "./markdown.js";
import { state } from "./state.js";
import { updateLogHtml } from "./update-log.js";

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
            <p>Горячая клавиша, автозапуск, поведение в трее и сведения о приложении.</p>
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
                <div class="settings-title">Окно, автозапуск и системный трей</div>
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
                  <div class="row-title">Запускать при входе в Windows</div>
                  <div class="row-desc">IPCHM будет автоматически запускаться в системном трее и не откроет главное окно. Профили останутся доступны по значку в трее и горячей клавише.</div>
                </div>
                <div class="settings-row-actions">
                  <span class="pill ${state.autostart ? "ok" : ""}">${state.autostart ? '<span class="status-dot ok"></span>Включено' : "Выключено"}</span>
                  <button class="btn ${state.autostart ? "btn-subtle" : "btn-accent"}" type="button" data-action="toggle-autostart" ${state.autostartSaving ? "disabled" : ""}>
                    ${state.autostartSaving ? '<span class="spinner"></span><span>Сохранение…</span>' : `${icon("startup")}<span>${state.autostart ? "Отключить" : "Включить"}</span>`}
                  </button>
                </div>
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

export {
  hotkeyCardBodyHtml,
  updateStatusText,
  updateProgressPercent,
  updateUpdateProgressDom,
  settingsViewHtml,
};
