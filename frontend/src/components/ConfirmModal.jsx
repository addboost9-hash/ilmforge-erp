import { DialogPanel } from './ui/dialogs';

/* A confirmation box controlled by the page (isOpen / onConfirm / onCancel).
   It draws the same box as confirmAction() in components/ui/dialogs.jsx:
   focus starts inside it (on Cancel when the action is risky), Tab stays in
   it, Escape closes it, and screen readers announce it as a dialog. */
export default function ConfirmModal({
  isOpen,
  title = 'Are you sure?',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  danger = false,
}) {
  if (!isOpen) return null;
  return (
    <DialogPanel
      title={title}
      message={message}
      danger={danger}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
