import { esc } from "./core.js";
import { icon } from "./icons.js";
import { statusInfo } from "./format.js";
import { state } from "./state.js";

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

export {
  adaptersViewHtml,
  adapterCardHtml,
};
