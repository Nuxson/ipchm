  const DEFAULT_HOTKEY = "Ctrl+Alt+Space";
  const UPDATE_LOG_KEY = "ipchm.updateLog.v1";
  const LAST_VERSION_KEY = "ipchm.lastVersion";
  const UPDATE_LOG_LIMIT = 80;

  const tauri = window.__TAURI__;

  const invoke = (cmd, args) => tauri.core.invoke(cmd, args);
  const listen = (event, handler) => tauri.event.listen(event, handler);

  function hasTauri() {
    return Boolean(tauri && tauri.core && tauri.event);
  }

  function isBackendNotReadyError(error) {
    return /state not managed|not managed/i.test(normalizeError(error));
  }

  async function invokeWhenReady(cmd, args) {
    let lastError = null;
    for (let attempt = 0; attempt < 25; attempt++) {
      try {
        return await invoke(cmd, args);
      } catch (error) {
        lastError = error;
        if (!isBackendNotReadyError(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    throw lastError;
  }

  // ---------------------------------------------------------------------------
  // Утилиты
  // ---------------------------------------------------------------------------

  const ESCAPE_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);

  function setHtmlIfChanged(element, html) {
    if (!element || element.__ipchmHtml === html) return false;
    if (element.innerHTML === html) {
      element.__ipchmHtml = html;
      return false;
    }
    element.__ipchmHtml = html;
    element.innerHTML = html;
    return true;
  }

  function normalizeError(error) {
    if (typeof error === "string") return error;
    if (error && typeof error.message === "string") return error.message;
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }

export {
  DEFAULT_HOTKEY,
  UPDATE_LOG_KEY,
  LAST_VERSION_KEY,
  UPDATE_LOG_LIMIT,
  invoke,
  listen,
  invokeWhenReady,
  hasTauri,
  esc,
  setHtmlIfChanged,
  normalizeError,
};
