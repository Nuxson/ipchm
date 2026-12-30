import { esc } from "./core.js";

  function formatLogTime(ms) {
    if (!ms) return "—";
    try {
      return new Date(ms).toLocaleString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch {
      return "—";
    }
  }

  function formatElapsed(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    if (total < 60) return `${total} с`;
    const minutes = Math.floor(total / 60);
    const rest = total % 60;
    return rest ? `${minutes} мин ${rest} с` : `${minutes} мин`;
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
        if (lower === "super" || lower === "meta" || lower === "win" || lower === "cmd" || lower === "command") return "Win";
        if (lower === "space") return "Space";
        if (lower === "return") return "Enter";
        if (lower === "escape") return "Esc";
        return part.length === 1 ? part.toUpperCase() : part;
      });
  }

  function prettyHotkey(accel) {
    return hotkeyParts(accel).join(" + ");
  }

  function renderKeys(accel, withPlus = false) {
    const parts = hotkeyParts(accel);
    return parts
      .map((part, index) => {
        const plus = withPlus && index > 0 ? '<span class="plus">+</span>' : "";
        return `${plus}<span class="keycap">${esc(part)}</span>`;
      })
      .join("");
  }

  function statusInfo(status) {
    const raw = String(status || "").trim();
    const lower = raw.toLowerCase();
    let label = raw || "Неизвестно";
    let tone = "off";
    if (lower === "up") {
      label = "Подключён";
      tone = "ok";
    } else if (lower === "disconnected") {
      label = "Отключён";
    } else if (lower === "disabled") {
      label = "Отключён в системе";
    } else if (lower === "not present") {
      label = "Не найден";
    } else if (lower === "lower layer down") {
      label = "Нет линка";
    } else if (lower === "dormant") {
      label = "Ожидание";
    }
    return { label, tone, up: tone === "ok" };
  }

  function formatDate(ms) {
    if (!ms) return "—";
    try {
      return new Date(ms).toLocaleString("ru-RU", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "—";
    }
  }

  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} МБ`;
    if (value >= 1024) return `${Math.round(value / 1024)} КБ`;
    return `${value} Б`;
  }

export {
  hotkeyParts,
  prettyHotkey,
  renderKeys,
  statusInfo,
  formatDate,
  formatLogTime,
  formatElapsed,
  formatBytes,
};
