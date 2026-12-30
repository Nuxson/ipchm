import { invoke, normalizeError } from "./core.js";
import { prettyHotkey } from "./format.js";
import { state } from "./state.js";
import { refreshUI } from "./render.js";
import { showToast } from "./dialogs.js";

  function startRecordingHotkey() {
    if (state.hotkeySaving) return;
    state.recordingHotkey = true;
    state.hotkeyError = "";
    refreshUI();
  }

  function cancelRecordingHotkey() {
    state.recordingHotkey = false;
    state.hotkeyError = "";
    refreshUI();
  }

  function keyFromCode(code) {
    const letter = /^Key([A-Z])$/.exec(code);
    if (letter) return letter[1];
    const digit = /^Digit(\d)$/.exec(code);
    if (digit) return digit[1];
    if (code === "Space") return "Space";
    if (/^F([1-9]|1[0-2])$/.test(code)) return code;
    return null;
  }

  async function commitHotkey(accelerator) {
    if (state.hotkeySaving) return;
    state.recordingHotkey = false;
    state.hotkeySaving = true;
    state.hotkeyError = "";
    refreshUI();

    try {
      const normalized = await invoke("set_hotkey", { hotkey: accelerator });
      state.settings.hotkey = normalized;
      state.hotkeyWarning = null;
      state.hotkeySaving = false;
      refreshUI();
      showToast(`Горячая клавиша изменена: ${prettyHotkey(normalized)}`, "success");
    } catch (error) {
      state.hotkeySaving = false;
      state.hotkeyError = normalizeError(error);
      refreshUI();
    }
  }

  function onHotkeyRecordKeydown(event) {
    if (!state.recordingHotkey) return;
    event.preventDefault();
    event.stopPropagation();

    if (event.key === "Escape") {
      cancelRecordingHotkey();
      return;
    }

    if (["Control", "Alt", "Shift", "Meta", "OS", "AltGraph"].includes(event.key)) return;

    if (event.metaKey) {
      state.hotkeyError = "Клавиша Windows не поддерживается в сочетаниях. Используйте Ctrl, Alt или Shift.";
      refreshUI();
      return;
    }

    const key = keyFromCode(event.code);
    if (!key) {
      state.hotkeyError = "Эта клавиша не поддерживается. Используйте букву, цифру, Space или F1–F12.";
      refreshUI();
      return;
    }

    const modifiers = [];
    if (event.ctrlKey) modifiers.push("Ctrl");
    if (event.altKey) modifiers.push("Alt");
    if (event.shiftKey) modifiers.push("Shift");

    if (!modifiers.length) {
      state.hotkeyError = "Добавьте хотя бы один модификатор: Ctrl, Alt или Shift.";
      refreshUI();
      return;
    }

    const accelerator = [...modifiers, key].join("+");
    commitHotkey(accelerator);
  }

export {
  startRecordingHotkey,
  cancelRecordingHotkey,
  keyFromCode,
  commitHotkey,
  onHotkeyRecordKeydown,
};
