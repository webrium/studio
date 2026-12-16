// Dialogs and toasts for the whole UI (and for module UI code). Built on SweetAlert2.
// Rule: never use window.alert / confirm / prompt. Import from here instead.
import Swal from 'sweetalert2';

const base = Swal.mixin({
  buttonsStyling: false,
  reverseButtons: true,
  focusCancel: true,
  customClass: {
    popup: 'studio-swal',
    title: 'studio-swal-title',
    htmlContainer: 'studio-swal-text',
    actions: 'studio-swal-actions',
    confirmButton: 'btn btn-primary btn-sm font-mono',
    cancelButton: 'btn btn-ghost btn-sm font-mono',
  },
});

/**
 * Ask for confirmation. Resolves true when confirmed, false otherwise.
 * `danger: true` makes the confirm button red. `text` is plain text (escaped);
 * use `html` only for trusted markup.
 */
export async function confirmDialog({ title, text, html, confirmText = 'Confirm', cancelText = 'Cancel', danger = false }) {
  const res = await base.fire({
    title,
    text: html ? undefined : text,
    html,
    showCancelButton: true,
    confirmButtonText: confirmText,
    cancelButtonText: cancelText,
    customClass: {
      popup: 'studio-swal',
      title: 'studio-swal-title',
      htmlContainer: 'studio-swal-text',
      actions: 'studio-swal-actions',
      confirmButton: `btn btn-sm font-mono ${danger ? 'btn-error' : 'btn-primary'}`,
      cancelButton: 'btn btn-ghost btn-sm font-mono',
    },
  });
  return res.isConfirmed;
}

/** Show a message the user must dismiss (for errors that need attention). */
export function messageDialog({ title, text, icon = 'info', confirmText = 'OK' }) {
  return base.fire({ title, text, icon, confirmButtonText: confirmText, focusCancel: false });
}

const toastBase = Swal.mixin({
  toast: true,
  position: 'bottom-end',
  showConfirmButton: false,
  timer: 3500,
  timerProgressBar: true,
  customClass: { popup: 'studio-swal studio-toast' },
});

/** Small non-blocking notice. type: success | error | info | warning */
export function toast(text, type = 'success') {
  return toastBase.fire({ icon: type, title: text });
}
