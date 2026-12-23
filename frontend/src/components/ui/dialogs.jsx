/* The app's own "Are you sure?" and "Type a name" boxes.
 *
 * window.confirm / alert / prompt looked like a browser error on a phone,
 * could not say which button deletes, and in the desktop app (Electron on
 * Windows) left text fields unable to take typing until the window was
 * clicked again. These are drop-in replacements that return a Promise:
 *
 *   if (!(await confirmAction('Delete this exam?'))) return;
 *   const reason = await askText({ title: 'Suspend school', label: 'Reason' });
 *
 * <DialogHost /> is mounted once in App.jsx. The wording of the buttons is
 * worked out from the question when the caller does not give it: "Delete
 * this exam?" gets a red "Delete" button, "Close without saving?" gets
 * "Discard changes" / "Keep editing".
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import { armBusy } from '../../utils/busyGuard';

let enqueue = null;
const waiting = [];
let seq = 0;

function open(item) {
  return new Promise((resolve) => {
    const full = { ...item, id: ++seq, resolve, trigger: typeof document !== 'undefined' ? document.activeElement : null };
    if (enqueue) enqueue(full);
    else waiting.push(full);
  });
}

const UNSAVED = /not saved|without saving|unsaved|discard/i;
const VERBS = /^\s*(?:⚠️\s*)?(permanently delete|delete all|delete|remove|offboard|publish|send|apply|undo|activate|replace|give|number|cancel|reset|restore|approve|reject|mark|archive|close|leave|switch|open)\b/i;
const DANGER = /^(permanently delete|delete all|delete|remove|offboard|cancel|reset|replace|reject|archive|undo)$/i;

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** Works out the buttons' wording and colour from the question. */
function describe(o) {
  const message = String(o.message ?? '');
  const out = { ...o, message };
  if (UNSAVED.test(message)) {
    out.confirmLabel ??= 'Discard changes';
    out.cancelLabel ??= 'Keep editing';
    out.danger ??= true;
  }
  const verb = (message.match(VERBS) || [])[1];
  if (verb) {
    const v = verb.toLowerCase();
    if (v === 'cancel') {
      out.confirmLabel ??= 'Yes, cancel it';
      out.cancelLabel ??= 'No, keep it';
    } else if (!['close', 'leave', 'switch', 'open'].includes(v)) {
      out.confirmLabel ??= v === 'permanently delete' ? 'Delete permanently' : cap(v);
    }
    out.danger ??= DANGER.test(v);
  }
  out.confirmLabel ??= 'Continue';
  out.cancelLabel ??= 'Cancel';
  out.danger = !!out.danger;
  return out;
}

/**
 * Ask a yes/no question. Resolves true when the person agrees.
 * @param {string|{title?:string,message?:string,confirmLabel?:string,cancelLabel?:string,danger?:boolean}} opts
 */
export function confirmAction(opts) {
  const o = typeof opts === 'string' ? { message: opts } : { ...(opts || {}) };
  return open({ kind: 'confirm', ...describe(o) });
}

/**
 * Ask for a line of text. Resolves the text, or null when cancelled.
 * `mustEqual` keeps the button off until exactly that text is typed (for
 * "type the school's name to delete it").
 * @param {{title?:string,message?:string,label?:string,placeholder?:string,defaultValue?:string,confirmLabel?:string,cancelLabel?:string,required?:boolean,mustEqual?:string,danger?:boolean,multiline?:boolean}} opts
 */
export function askText(opts = {}) {
  return open({
    kind: 'prompt',
    confirmLabel: 'OK',
    cancelLabel: 'Cancel',
    ...opts,
    danger: !!opts.danger,
  });
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The box itself. Also used by ConfirmModal so both look the same. */
export function DialogPanel({ title, message, danger, confirmLabel, cancelLabel, onConfirm, onCancel, children, confirmDisabled, busy, initialFocus = 'auto' }) {
  const panelRef = useRef(null);
  const cancelRef = useRef(null);
  const confirmRef = useRef(null);
  const titleId = useId();
  const bodyId = useId();
  // Read through a ref: the parent passes a new function on every render,
  // and focus must be placed once, when the box opens.
  const cancelFn = useRef(onCancel);
  cancelFn.current = onCancel;

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return undefined;
    // A risky action starts on "Cancel", so Enter cannot delete by accident.
    const first = initialFocus === 'auto'
      ? (panel.querySelector('[data-autofocus]') || (danger ? cancelRef.current : confirmRef.current))
      : null;
    (first || panel).focus({ preventScroll: true });

    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); cancelFn.current(); return; }
      if (e.key !== 'Tab') return;
      const items = [...panel.querySelectorAll(FOCUSABLE)];
      if (!items.length) return;
      const a = items[0];
      const z = items[items.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    panel.addEventListener('keydown', onKey);
    return () => panel.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The page behind does not scroll while the box is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const Icon = danger ? AlertTriangle : HelpCircle;
  const longMessage = message && !title;
  return (
    <div className="ilm-dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div
        ref={panelRef}
        className={`ilm-dialog${danger ? ' is-danger' : ''}`}
        role={danger ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message && title ? bodyId : undefined}
        tabIndex={-1}
      >
        <div className="ilm-dialog-head">
          <span className="ilm-dialog-icon" aria-hidden="true"><Icon size={20} /></span>
          <h2 id={titleId} className={`ilm-dialog-title${longMessage ? ' is-message' : ''}`}>{title || message || 'Are you sure?'}</h2>
        </div>
        {title && message ? <p id={bodyId} className="ilm-dialog-body">{message}</p> : null}
        {children}
        <div className="ilm-dialog-actions">
          <button ref={cancelRef} type="button" className="btn btn-secondary" onClick={onCancel}>{cancelLabel}</button>
          <button
            ref={confirmRef}
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
            disabled={confirmDisabled}
            aria-busy={busy ? 'true' : undefined}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function PromptBody({ item, value, setValue, onSubmit }) {
  const id = useId();
  const Field = item.multiline ? 'textarea' : 'input';
  return (
    <form className="ilm-dialog-field" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      {item.label ? <label htmlFor={id}>{item.label}</label> : null}
      <Field
        id={id}
        data-autofocus
        className="form-input"
        value={value}
        placeholder={item.placeholder || ''}
        onChange={(e) => setValue(e.target.value)}
        aria-label={item.label ? undefined : (item.title || 'Your answer')}
        autoComplete="off"
        rows={item.multiline ? 3 : undefined}
        onKeyDown={item.multiline ? (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onSubmit(); } : undefined}
      />
      {item.mustEqual ? <p className="ilm-dialog-hint">Type <strong>{item.mustEqual}</strong> to continue.</p> : null}
    </form>
  );
}

/** Shows the boxes asked for by confirmAction / askText, one at a time. */
export function DialogHost() {
  const [queue, setQueue] = useState([]);
  const [value, setValue] = useState('');
  const current = queue[0];

  useEffect(() => {
    enqueue = (item) => setQueue((q) => [...q, item]);
    if (waiting.length) setQueue((q) => [...q, ...waiting.splice(0)]);
    return () => { enqueue = null; };
  }, []);

  useEffect(() => { if (current?.kind === 'prompt') setValue(current.defaultValue ?? ''); }, [current]);

  const finish = useCallback((result) => {
    if (!current) return;
    const { trigger } = current;
    setQueue((q) => q.slice(1));
    // Back to the button that asked, and that button (not the "Delete" in
    // the box, which is gone) shows the spinner while the delete runs.
    if (trigger && trigger.isConnected && typeof trigger.focus === 'function') {
      try { trigger.focus({ preventScroll: true }); } catch { /* not focusable */ }
      if (result !== null && result !== false) armBusy(trigger);
    }
    current.resolve(result);
  }, [current]);

  if (!current) return null;

  if (current.kind === 'prompt') {
    const text = value.trim();
    const blocked = (current.required && !text) || (current.mustEqual != null && value.trim() !== current.mustEqual);
    const submit = () => { if (!blocked) finish(current.multiline ? value : text); };
    return (
      <DialogPanel
        key={current.id}
        title={current.title || current.message}
        message={current.title ? current.message : ''}
        danger={current.danger}
        confirmLabel={current.confirmLabel}
        cancelLabel={current.cancelLabel}
        confirmDisabled={blocked}
        onConfirm={submit}
        onCancel={() => finish(null)}
      >
        <PromptBody item={current} value={value} setValue={setValue} onSubmit={submit} />
      </DialogPanel>
    );
  }

  return (
    <DialogPanel
      key={current.id}
      title={current.title}
      message={current.message}
      danger={current.danger}
      confirmLabel={current.confirmLabel}
      cancelLabel={current.cancelLabel}
      onConfirm={() => finish(true)}
      onCancel={() => finish(false)}
    />
  );
}
