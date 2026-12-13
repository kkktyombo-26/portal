'use client';
/**
 * Editable.jsx — text you change by typing on it
 * ──────────────────────────────────────────────
 * Ref: BSS-KKKT-2026-051
 *
 * The content editor used to be a form on the left and a picture of the
 * result on the right. Every change meant finding the field whose name you
 * hoped matched the words you could see, typing into it, and looking across
 * to check. For a page in two languages, with eleven fields on a hero slide,
 * that is a translation exercise on top of the actual work.
 *
 * So the picture is now the form. This is the piece that makes that possible:
 * one span of text that looks exactly like the page's own, and edits when you
 * click it.
 *
 * ─── WHY contentEditable AND NOT AN INPUT ────────────────────────────────────
 * An <input> cannot inherit the hero's clamp(1.8rem,5vw,3rem) display face and
 * wrap across three lines, and an auto-growing textarea behind a transparent
 * background is a worse version of this with more code. The element below IS
 * the heading — same tag, same style object copied from the page — and the
 * browser edits it.
 *
 * ─── THE ONE RULE ────────────────────────────────────────────────────────────
 * React must never own the text. If it renders children into a
 * contentEditable, every keystroke that reaches state re-renders the node and
 * the caret jumps to the start — the classic failure of this pattern. So:
 *
 *   • the element is rendered with NO children, ever;
 *   • the text is written to el.textContent by the effect below;
 *   • the effect refuses to write while the element has focus;
 *   • the value is read back on blur, and only then does state change.
 *
 * Typing therefore causes no React work at all, which is also why a slide with
 * a background photo does not stutter while you type the title over it.
 *
 * ─── PLACEHOLDER ─────────────────────────────────────────────────────────────
 * data-empty + a ::after rule in the stylesheet (see BlockPreview). Writing
 * the placeholder into the node would make textContent a lie, and the first
 * person to save without touching a field would publish the word "Eyebrow" to
 * the parish website.
 */

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

/** Put the caret at the end of a node, which is where a person who just
 *  clicked a short label expects it. */
function caretToEnd(el) {
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  } catch {
    /* jsdom, or a node that is not laid out yet — focus alone is enough */
  }
}

export default function Editable({
  /** The saved text. */
  value = '',
  /** Called with the new text when the field is left, and only if it changed. */
  onCommit,
  /** Shown dimmed when the field is empty. */
  placeholder = '',
  /** The schema's limit for this field. Typing stops here rather than
   *  truncating on save, so nobody loses a sentence they watched appear. */
  maxLength,
  /** Enter: 'commit' blurs (most fields), 'split' hands the current text to
   *  onEnter (title lines), 'newline' allows a line break (unused so far).
   *
   *  ⚠ 'split' does NOT commit first. It used to, and then the handler added
   *    its new line from the array it had captured BEFORE that commit landed,
   *    so the second setState overwrote the first and the line you had just
   *    typed came back empty. onEnter is given the text and owns the whole
   *    write. */
  enter = 'commit',
  onEnter,
  /** Backspace in an already-empty field — how a title line is removed. */
  onBackspaceEmpty,
  /** Focus this field as soon as it appears (a row that was just added). */
  autoFocus = false,
  /** The element to draw. Pass the same tag the page uses. */
  as: Tag = 'span',
  style,
  className = '',
  title,
  'aria-label': ariaLabel,
}) {
  const ref = useRef(null);
  /** The text as it was when the field was focused, for Escape. */
  const entry = useRef(value);
  /** Set while Escape is being handled, so blur does not commit the revert. */
  const reverting = useRef(false);

  const text = value == null ? '' : String(value);

  const markEmpty = useCallback((el) => {
    if (el) el.dataset.empty = el.textContent.length === 0 ? '1' : '0';
  }, []);

  // The text comes from props, except while somebody is typing it.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (document.activeElement === el) return;
    if (el.textContent !== text) el.textContent = text;
    markEmpty(el);
  }, [text, markEmpty]);

  /**
   * The length limit, as a native listener.
   *
   * ⚠ NOT React's onBeforeInput. That one is a polyfill synthesised from
   *   keypress/textInput/compositionend, and calling preventDefault on the
   *   synthetic event does not reliably stop the real insertion in a
   *   contentEditable. The native event does.
   */
  useEffect(() => {
    const el = ref.current;
    if (!el || !maxLength) return undefined;
    const guard = (e) => {
      const adding = (e.data ?? '').length;
      if (!adding) return;
      const selected = String(window.getSelection?.() ?? '').length;
      if (el.textContent.length - selected + adding > maxLength) e.preventDefault();
    };
    el.addEventListener('beforeinput', guard);
    return () => el.removeEventListener('beforeinput', guard);
  }, [maxLength]);

  useLayoutEffect(() => {
    if (!autoFocus) return;
    const el = ref.current;
    if (!el) return;
    el.focus();
    caretToEnd(el);
  }, [autoFocus]);

  const commit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const next = el.textContent.replace(/ /g, ' ');
    if (next !== text) onCommit?.(next);
  }, [onCommit, text]);

  return (
    <Tag
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      spellCheck={false}
      tabIndex={0}
      className={`ed-field ${className}`.trim()}
      data-ph={placeholder}
      data-empty={text.length === 0 ? '1' : '0'}
      title={title}
      aria-label={ariaLabel || placeholder || undefined}
      style={style}
      onFocus={() => { entry.current = ref.current?.textContent ?? ''; }}
      onBlur={() => {
        if (reverting.current) { reverting.current = false; return; }
        commit();
      }}
      onInput={() => markEmpty(ref.current)}
      // Plain text only. A paste out of Word otherwise carries its own fonts
      // and colours into the parish homepage.
      onPaste={(e) => {
        e.preventDefault();
        const plain = (e.clipboardData?.getData('text/plain') ?? '').replace(/\s+/g, ' ');
        if (!plain) return;
        const el = ref.current;
        const room = maxLength ? Math.max(0, maxLength - el.textContent.length) : plain.length;
        const slice = plain.slice(0, room);
        if (!slice) return;
        if (typeof document.execCommand === 'function') {
          document.execCommand('insertText', false, slice);
        } else {
          el.textContent += slice;
        }
        markEmpty(el);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          const el = ref.current;
          reverting.current = true;
          if (el) { el.textContent = entry.current; markEmpty(el); }
          el?.blur();
          e.preventDefault();
          return;
        }
        if (e.key === 'Enter') {
          if (enter === 'newline') return;
          e.preventDefault();
          if (enter === 'split' && onEnter) {
            onEnter(ref.current?.textContent.replace(/\u00a0/g, ' ') ?? '');
            return;
          }
          ref.current?.blur();
          return;
        }
        if (e.key === 'Backspace' && onBackspaceEmpty) {
          const el = ref.current;
          if (el && el.textContent.length === 0) { e.preventDefault(); onBackspaceEmpty(); }
        }
      }}
    />
  );
}