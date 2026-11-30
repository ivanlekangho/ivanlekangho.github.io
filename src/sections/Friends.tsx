import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Album from '../components/Album'
import Sheet from '../components/Sheet'
import Wall from '../components/Wall'
import { ALBUMS, type Album as Book } from '../data/friends'
import { wallReady } from '../data/wall'
import { lockAgain } from '../lib/friends'

/**
 * The room behind the portrait.
 *
 * Not in lib/pages, so the bar does not draw it and tools/routes.mjs does
 * not prerender it or put it in the sitemap — which means no crawler is
 * handed the address, and a visit to it by somebody who has not said the
 * word is sent home by App before this ever renders.
 *
 * A shelf, and then an album. Picking one off the shelf and opening it are
 * two different actions on a real bookshelf and they are two here: the row
 * is spines, and the book only folds open once it has been taken down.
 * That is also what gives each album the whole width of a wide sheet
 * rather than a third of the page.
 */
export default function Friends() {
  const nav = useNavigate()
  const [open, setOpen] = useState<Book | null>(null)
  /* Flutterer first. The albums are the thing that was here before and
     the wall is the thing people come back for, so the one that changes
     is the one you land on. */
  const [view, setView] = useState<'flutterer' | 'gallery'>('flutterer')

  const tab = (which: typeof view) => ({
    type: 'button' as const,
    className: view === which ? 'menu-link is-here' : 'menu-link',
    'aria-current': view === which ? ('page' as const) : undefined,
    onClick: () => setView(which),
  })

  return (
    <section className="band band-last friends">
      {/* Built from the site bar's own classes rather than a second set,
          so the two labels line up exactly where the five used to and the
          name keeps the room it reserves for itself. */}
      <header className="menu">
        <nav className="menu-inner" aria-label="Rooms">
          <ul>
            <li><button {...tab('gallery')}>gallery</button></li>
            <li><button {...tab('flutterer')}>flutterer</button></li>
          </ul>
        </nav>
      </header>

      <div className="shell">
        {/* The way out, where the way in was. The portrait is at the top
            left of every page on this site, so the control that puts it
            back is under it rather than at the foot of a page you have to
            scroll to the end of. */}
        <p className="lockup">
          <button
            type="button"
            className="lock-btn"
            onClick={() => { lockAgain(); nav('/home') }}
          >
            <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"
              fill="none" stroke="currentColor" strokeWidth="1.9"
              strokeLinecap="round" strokeLinejoin="round">
              <rect x="4.5" y="10.5" width="15" height="10" rx="1.5" />
              <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
            </svg>
            lock page
          </button>
        </p>

        <h1 className="h-hero">welcome 🖖</h1>

        {view === 'gallery' && (
        <ul className="shelf">
          {ALBUMS.map((book) => (
            <li key={book.slug}>
              <button
                type="button"
                className="shelf-book"
                onClick={() => setOpen(book)}
                aria-haspopup="dialog"
              >
                <span className="shelf-name">{book.title}</span>
              </button>
            </li>
          ))}
        </ul>
        )}

        {/* Outside the galleries, under them. The albums are the thing
            people came for and the wall is what they do once they have
            looked — and a comment box above a photobook would have read as
            a caption on it.

            Absent entirely until data/wall is filled in, rather than
            rendered as a box that throws when you press post. */}
        {view === 'flutterer' && wallReady && <Wall />}

      </div>

      {open && (
        <Sheet onClose={() => setOpen(null)} label={`${open.title} — album`} wide>
          <h2 className="sheet-title">{open.title}</h2>
          {/* Keyed by slug so moving from one album to another builds a new
              Album rather than reusing the old one's state — otherwise the
              second opens already turned to the page the first was on. */}
          <Album key={open.slug} book={open} />
        </Sheet>
      )}
    </section>
  )
}
