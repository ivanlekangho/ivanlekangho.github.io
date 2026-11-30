import { useEffect, useRef, useState } from 'react'
import { PHONE, useMedia } from '../lib/media'
import type { Album as Book, Leaf } from '../data/friends'

/**
 * An album, as the printed thing.
 *
 * It borrows components/Book's markup wholesale — `.book-stage`, the two
 * halves, the leaf with a face on either side — so the fold, the stacked
 * paper under a shut cover and the gutter shadows all come from the
 * stylesheet already there rather than from a second copy of it. What it
 * does not borrow is Book itself, and that is deliberate: Book is driven
 * by a PDF manifest where every page is the same shape, and threading a
 * video and three differently-proportioned photographs through it would
 * have made it worse at the job it already does.
 *
 * Two things are therefore new here. A page is a fixed box with the
 * picture contained inside it, because a spread whose halves are
 * different heights is not a spread. And a page can be a clip.
 *
 * The cover is drawn rather than photographed. A photobook whose cover is
 * its own first picture has to have one, and an empty album still wants a
 * front — which is the whole of why zhihanna's has a cover to look at
 * rather than being hidden until it has something in it.
 */

/** Matches --leaf-turn in the stylesheet. */
const TURN_MS = 900

type Turn = 'shut' | 'opening' | 'open' | 'closing'

/**
 * One page.
 *
 * `own` is the difference between the two layouts, and getting it wrong
 * clips the picture. In a spread the PAGE carries the shape — a fixed 3:4
 * box — and the media is laid into it by object-fit, the way a print sits
 * on a mount. In a column there is no spread to keep square, so the page
 * takes the file's own proportions instead and nothing is letterboxed.
 *
 * It must be the page and never the media. Putting an aspect-ratio on the
 * video alongside `max-width: 100%` let the width resolve first: measured,
 * a 9:16 clip came out 416x740 inside a 416x555 page and lost 185px off
 * the bottom to `overflow: hidden`.
 */
function Face({ leaf, eager, own }: { leaf: Leaf | undefined; eager?: boolean; own?: boolean }) {
  if (!leaf) return <span className="album-page is-blank" />

  return (
    <span
      className="album-page"
      style={own ? { aspectRatio: `${leaf.w} / ${leaf.h}` } : undefined}
    >
      {leaf.clip ? (
        <video
          src={leaf.clip}
          poster={leaf.poster}
          controls
          playsInline
          preload="metadata"
        />
      ) : (
        <img
          src={leaf.src}
          alt={leaf.alt ?? ''}
          width={leaf.w}
          height={leaf.h}
          loading={eager ? 'eager' : 'lazy'}
        />
      )}
      {leaf.say && <span className="album-say">{leaf.say}</span>}
    </span>
  )
}

function Cover({ book }: { book: Book }) {
  return (
    <span className="album-cover">
      <span className="album-cover-name">{book.title}</span>
      <span className="album-cover-count">
        {book.leaves.length === 0
          ? 'empty'
          : `${book.leaves.length} ${book.leaves.length === 1 ? 'leaf' : 'leaves'}`}
      </span>
    </span>
  )
}

/**
 * On a phone it is not a book, for the same reasons it is not one in
 * components/Pages: no room for a spread, nothing for a fold to fold
 * against, and a thumb that is already scrolling. So it is the leaves, in
 * a column, at the size of the screen.
 */
function Column({ book }: { book: Book }) {
  if (book.leaves.length === 0) {
    return <p className="album-bare">Nothing in here yet.</p>
  }
  return (
    <div className="album-column">
      {book.leaves.map((leaf, i) => (
        <Face key={leaf.src ?? leaf.clip ?? i} leaf={leaf} eager={i < 2} own />
      ))}
    </div>
  )
}

export default function Album({ book }: { book: Book }) {
  const phone = useMedia(PHONE)
  const [turn, setTurn] = useState<Turn>('shut')
  /** Index into `leaves` of the left page on view. Shut, there is none. */
  const [left, setLeft] = useState(0)
  const timer = useRef(0)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const n = book.leaves.length
  /* The left page of the last spread. Leaves pair 0–1, 2–3, and so on. */
  const lastLeft = Math.max(0, n % 2 === 0 ? n - 2 : n - 1)
  const moving = turn === 'opening' || turn === 'closing'

  const open = () => {
    if (turn !== 'shut' || n === 0) return
    setLeft(0)
    setTurn('opening')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setTurn('open'), TURN_MS)
  }

  const shut = () => {
    if (turn !== 'open') return
    setTurn('closing')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setTurn('shut'), TURN_MS)
  }

  /* Back from the first spread shuts it, rather than doing nothing — which
     is what the object in front of you would do. */
  const back = () => {
    if (moving) return
    if (left <= 0) shut()
    else setLeft((i) => Math.max(0, i - 2))
  }
  const forward = () => {
    if (moving) return
    if (turn === 'shut') open()
    else setLeft((i) => Math.min(lastLeft, i + 2))
  }

  useEffect(() => {
    if (phone) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); forward() }
      if (e.key === 'ArrowLeft') { e.preventDefault(); back() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (phone) return <Column book={book} />

  const showLeaf = turn !== 'open'

  return (
    <div className={`book album is-${turn}`}>
      <div className="book-stage">
        {/* The spread underneath. While it is shut the left half has
            nothing to show — the cover has not turned — so the stylesheet
            holds it back rather than letting it peep out beside the
            cover. */}
        <span className="book-half"><Face leaf={book.leaves[left]} eager /></span>
        <span className="book-half"><Face leaf={book.leaves[left + 1]} eager /></span>

        {showLeaf && (
          <span className="book-leaf" aria-hidden={turn !== 'shut'}>
            <span className="leaf-face leaf-front"><Cover book={book} /></span>
            <span className="leaf-face leaf-back"><Face leaf={book.leaves[0]} eager /></span>
          </span>
        )}

        {turn === 'shut' && n > 0 && (
          <button type="button" className="book-open" onClick={open}
            aria-label={`Open ${book.title}`} />
        )}
      </div>

      <div className="book-nav">
        <button type="button" className="book-arrow" onClick={back}
          disabled={moving || turn === 'shut'} aria-label="Previous page">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4 7 12l8 8"
            fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>

        <p className="book-folio">
          {n === 0
            ? 'empty'
            : turn === 'open'
              ? `${left + 1}${book.leaves[left + 1] ? `–${left + 2}` : ''} of ${n}`
              : `${n} ${n === 1 ? 'leaf' : 'leaves'}`}
        </p>

        <button type="button" className="book-arrow" onClick={forward}
          disabled={moving || n === 0 || (turn === 'open' && left >= lastLeft)}
          aria-label="Next page">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4l8 8-8 8"
            fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
    </div>
  )
}
