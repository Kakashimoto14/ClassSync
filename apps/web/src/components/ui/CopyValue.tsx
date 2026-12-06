import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import './copy-value.css';

// One plain address only: no display name, no list, and nothing that could add mailto fields.
const SHAPE = /^[^\s@<>()[\]\\,;:"?#&/%]+@[^\s@<>()[\]\\,;:"?#&/%]+\.[^\s@<>()[\]\\,;:"?#&/%]+$/;

async function writeClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  // Older or non-secure contexts: a transient, off-screen selection.
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0';
  document.body.appendChild(field);
  field.select();
  const ok = document.execCommand('copy');
  field.remove();
  if (!ok) throw new Error('copy unavailable');
}

/** One-click copy with instant, announced confirmation and an honest failure message. */
export function CopyValue({ value, label, text = 'Copy' }: { value: string; label: string; text?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    try {
      await writeClipboard(value);
      setState('copied');
    } catch {
      setState('failed');
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 2000);
  }

  return (
    <>
      <button
        type="button"
        className="copy-value"
        data-state={state}
        onClick={() => void copy()}
        aria-label={`Copy ${label}`}
      >
        {state === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        <span aria-hidden="true">
          {state === 'copied' ? 'Copied' : state === 'failed' ? 'Press Ctrl+C' : text}
        </span>
      </button>
      <span role="status" className="visually-hidden">
        {state === 'copied' ? `${label} copied` : state === 'failed' ? `Could not copy ${label}` : ''}
      </span>
    </>
  );
}

/** A mail link that is safe to render for any stored value, with a one-click copy beside it. */
export function EmailLink({ address, copy = true }: { address: string; copy?: boolean }) {
  const clean = address.trim();
  if (!SHAPE.test(clean)) return <span className="contact-value">{address}</span>;
  return (
    <span className="contact-value">
      <a className="contact-link" href={`mailto:${encodeURIComponent(clean).replace('%40', '@')}`} rel="noopener noreferrer">
        {clean}
      </a>
      {copy && <CopyValue value={clean} label="email address" />}
    </span>
  );
}
