"use client";
import { useEffect, useRef } from 'react';

/* ─── Visual language (BSS-KKKT-2026-063) ─────────────────────────────────────
 * ⚠ THIS MODAL WAS WEARING A DIFFERENT PALETTE.
 *
 *   The accent bar was `linear-gradient(90deg, #B45309, #FCD34D, #B45309)` —
 *   AMBER — under a comment reading "matches the design system". The design
 *   system is navy/plum and gold; amber appears nowhere else in it. The bar
 *   was a leftover from an earlier theme, and the comment asserting otherwise
 *   is why it survived this long.
 *
 *   Seven more literals went with it: #FFFFFF for the panel, #F5F4F0 for the
 *   header rule, rgba(20,16,12,.72) for the overlay — a WARM near-black, where
 *   every other overlay in the app is the navy — plus rgba(68,64,60,.12) for
 *   the border and two rgba(0,0,0,…) shadows. Eight hand-mixed colours in a
 *   fifty-line component, in an app whose other files are checked for exactly
 *   this.
 *
 *   `fontFamily: 'Lora, Georgia, serif'` was hardcoded on the title too, where
 *   the rest of the app writes .font-display and lets globals.css decide what
 *   the display face is.
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * How many modals are currently holding the body scroll-lock.
 *
 * ⚠ WHY A COUNTER AND NOT A BOOLEAN. The effect's cleanup set
 *   `document.body.style.overflow = ''` unconditionally. With two modals open
 *   — the member register opens a confirm dialog over the profile modal —
 *   closing the INNER one released the lock while the outer was still up, and
 *   the page behind it started scrolling again. A count means the last one out
 *   turns off the light.
 *
 *   It lives at module scope on purpose: it is a property of the document, and
 *   every Modal in the tree is talking about the same <body>.
 */
let scrollLocks = 0;

export default function Modal({ isOpen, onClose, title, children }) {
  const overlayRef = useRef(null);

  // ⚠ onClose is usually an inline arrow at the call site (the member register
  //   passes `() => setDeleteId(null)`), so a new function identity arrives on
  //   every parent render. With onClose in the dependency list this effect
  //   tore down and rebuilt the listener — and touched document.body — on
  //   every one of them. The ref keeps the latest handler without making the
  //   effect depend on its identity.
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const onKey = (e) => { if (e.key === 'Escape') closeRef.current?.(); };
    document.addEventListener('keydown', onKey);

    scrollLocks += 1;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', onKey);
      scrollLocks = Math.max(0, scrollLocks - 1);
      if (scrollLocks === 0) document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      ref={overlayRef}
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
      className="modal-overlay"
      style={{ padding: 16 }}
    >
      <div
        className="modal"
        style={{
          position: 'relative',
          overflow: 'hidden',
          width: '100%',
          maxWidth: 480,
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* The gold rule, which is what the app's other dark edges use. The
            .gold-bar-h class carries it, so the gradient is defined once. */}
        <div
          className="gold-bar-h"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, borderRadius: 0 }}
        />

        {/* Header */}
        <div className="modal-header" style={{ flexShrink: 0 }}>
          <h2 className="modal-title font-display">{title}</h2>
          <button
            onClick={onClose}
            className="btn btn-ghost btn-icon btn-sm"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div className="modal-body" style={{ flex: 1, overflowY: 'auto' }}>
          {children}
        </div>
      </div>
    </div>
  );
}