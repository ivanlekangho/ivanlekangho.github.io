import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * An overlay, and the five things every overlay on this site has to get
 * right: escape closes it, the scrim closes it, focus moves into it and
 * comes back out to whatever opened it, the room stops owning the wheel
 * while it is up, and the page behind it does not scroll.
 *
 * Extracted from PieceSheet, which was the only overlay here until the work
 * grid needed one per card. The behaviour is shared; only the skin is not.
 *
 * Two skins. `paper` is foxed parchment and belongs to the score, because
 * that is what a score is printed on. `panel` follows the lighting board
 * like the rest of the page, and is for everything that is not a score — a
 * paper on authorship inequality laid out on simulated parchment would be a
 * costume, not a design.
 *
 * It renders into <body> through a portal, and that is not tidiness. A
 * sheet is opened from inside a chapter, and the chapters carry a
 * transform so they can recede as the next one covers them — and ANY
 * transform, `scale(1)` included, makes an element the containing block for
 * every `position: fixed` descendant. Left in place, this layer sized
 * itself to the chapter instead of to the window: measured at 1440x1790 on
 * a 1440x900 screen, with its top edge 56px down. A portal is the fix that
 * does not require the rest of the page to avoid transforms for ever.
 */
export default function Sheet({
  onClose, label, tone = 'panel', wide = false, children,
}: {
  onClose: () => void
  label: string
  tone?: 'paper' | 'panel'
  /** A document sheet, which is mostly a page of music and wants the room. */
  wide?: boolean
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const restore = useRef<Element | null>(null)

  /* `onClose` through a ref, and the effect with no dependencies.
   *
   * IT USED TO DEPEND ON `onClose`, AND THAT WAS A REAL BUG. Every caller
   * passes a fresh arrow — `onClose={() => setOpen(null)}` — so the
   * identity changed on every render, the effect tore down and set up
   * again, and `box.current.focus()` ran each time. A sheet with nothing
   * to type in never showed it; the karma adjustment did, immediately:
   * one character went in, the state change re-ran the effect, focus
   * jumped from the input back to the dialog, and the next keystroke went
   * nowhere. Reported as "won't let me type more than one character",
   * which is exactly what it was.
   *
   * Mounting is a mount-time concern, so it belongs in an effect that
   * runs once. The key handler needs the current callback, which is what
   * the ref is for — one listener, never re-subscribed, always calling
   * the latest. */
  const bye = useRef(onClose)
  bye.current = onClose

  useEffect(() => {
    restore.current = document.activeElement
    box.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') bye.current() }
    document.addEventListener('keydown', onKey)
    /* The room normally owns the wheel; while a sheet is up it does not. */
    document.documentElement.setAttribute('data-sheet', '')
    return () => {
      document.removeEventListener('keydown', onKey)
      document.documentElement.removeAttribute('data-sheet')
      ;(restore.current as HTMLElement | null)?.focus?.()
    }
  }, [])

  return createPortal(
    <div className="sheet-layer">
      <div className="sheet-scrim" onClick={onClose} aria-hidden="true" />
      <div className={[
        'sheet', tone === 'paper' ? 'sheet-paper' : 'sheet-panel', wide ? 'sheet-wide' : '',
      ].filter(Boolean).join(' ')}
        role="dialog" aria-modal="true" aria-label={label}
        ref={box} tabIndex={-1} data-keeps-scroll>
        <button type="button" className="sheet-close" onClick={onClose} aria-label="Close">
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
            <path d="M6 6 L18 18 M18 6 L6 18" fill="none" stroke="currentColor"
              strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
        <div className="sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
