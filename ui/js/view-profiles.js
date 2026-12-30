import { esc, setHtmlIfChanged } from "./core.js";
import { icon } from "./icons.js";
import { statusInfo } from "./format.js";
import { state } from "./state.js";
import { applyProgressHtml } from "./apply-progress.js";
import { renderView } from "./render.js";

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

export {
  loadingViewHtml,
  profilesViewHtml,
  profileListHtml,
  editorEmptyHtml,
  editorBadgeClass,
  editorBadgeInner,
  saveStateInfo,
  fieldErrorHtml,
  adapterInsightHtml,
  adapterOptionsHtml,
  editorPanelHtml,
  updateEditorMeta,
  rerenderEditorPanel,
  clearFieldError,
  scrollToFirstError,
};
