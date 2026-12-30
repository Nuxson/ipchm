import { esc } from "./core.js";
import { icon } from "./icons.js";
import { state } from "./state.js";
import { appendUpdateLog } from "./update-log.js";
import { deleteProfile } from "./actions.js";

  function renderModal() {
    const root = document.getElementById("modal-root");
    if (!root) return;
    const dialog = state.dialog;
    if (!dialog) {
      root.innerHTML = "";
      return;
    }

    const isDelete = dialog.type === "delete";
    const isUpdate = dialog.type === "update";
    root.innerHTML = `
      <div class="modal-backdrop" data-modal-backdrop="true">
        <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" aria-describedby="dialog-text">
          <div class="dialog-icon ${isUpdate ? "accent" : ""}">${icon(isDelete ? "trash" : isUpdate ? "download" : "circleAlert")}</div>
          <h3 id="dialog-title">${esc(dialog.title)}</h3>
          <p class="dialog-text" id="dialog-text">${esc(dialog.text)}</p>
          ${dialog.notesHtml ? `<div class="dialog-notes markdown-body">${dialog.notesHtml}</div>` : ""}
          <div class="dialog-actions">
            <button class="btn btn-subtle" type="button" data-dialog-cancel="true">${esc(dialog.cancelLabel || "Отмена")}</button>
            <button class="btn ${isDelete || dialog.confirmDanger ? "btn-danger-solid" : "btn-accent"}" type="button" data-dialog-confirm="true">${esc(dialog.confirmLabel || "Продолжить")}</button>
          </div>
        </div>
      </div>`;

    const cancel = root.querySelector("[data-dialog-cancel]");
    if (cancel) cancel.focus();
  }

  function openDialog(dialog) {
    state.dialog = dialog;
    renderModal();
  }

  function closeDialog() {
    state.dialog = null;
    renderModal();
  }

  function cancelDialog() {
    const dialog = state.dialog;
    if (!dialog) return;
    closeDialog();
    if (dialog.type === "update") {
      appendUpdateLog("info", "Обновление отложено пользователем.");
    }
    if (typeof dialog.onCancel === "function") dialog.onCancel();
  }

  function confirmDialog() {
    const dialog = state.dialog;
    if (!dialog) return;
    if (dialog.type === "delete") {
      closeDialog();
      deleteProfile(dialog.id, dialog.name);
      return;
    }
    closeDialog();
    if (typeof dialog.onConfirm === "function") dialog.onConfirm();
  }

  let toastCounter = 0;

  function dismissToast(element) {
    if (!element || !element.isConnected) return;
    clearTimeout(element._timer);
    element.classList.add("leaving");
    setTimeout(() => element.remove(), 190);
  }

  function showToast(message, kind = "info", duration) {
    const stack = document.getElementById("toast-stack");
    if (!stack) return;
    const toast = document.createElement("div");
    toast.className = `toast ${kind}`;
    toast.dataset.toastId = String(++toastCounter);
    const iconName = kind === "success" ? "checkCircle" : kind === "error" ? "circleAlert" : "info";
    toast.innerHTML = `
      <span class="toast-icon">${icon(iconName)}</span>
      <div class="toast-body">${esc(message)}</div>
      <button class="toast-close" type="button" aria-label="Закрыть уведомление">${icon("x")}</button>`;
    toast.querySelector(".toast-close").addEventListener("click", () => dismissToast(toast));
    stack.appendChild(toast);
    const timeout = duration ?? (kind === "error" ? 8000 : kind === "success" ? 4500 : 6000);
    toast._timer = setTimeout(() => dismissToast(toast), timeout);
    while (stack.children.length > 4) {
      const first = stack.firstElementChild;
      if (first) {
        clearTimeout(first._timer);
        first.remove();
      }
    }
  }

export {
  renderModal,
  openDialog,
  closeDialog,
  cancelDialog,
  confirmDialog,
  dismissToast,
  showToast,
};
