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

  return (
    <section className="band band-last">
      <div className="shell">
        <h1 className="h-hero">welcome 🖖</h1>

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
                <span className="shelf-count">
                  {book.leaves.length === 0
                    ? 'empty'
                    : `${book.leaves.length} ${book.leaves.length === 1 ? 'leaf' : 'leaves'}`}
                </span>
              </button>
            </li>
          ))}
        </ul>

        {/* Outside the galleries, under them. The albums are the thing
            people came for and the wall is what they do once they have
            looked — and a comment box above a photobook would have read as
            a caption on it.

            Absent entirely until data/wall is filled in, rather than
            rendered as a box that throws when you press post. */}
        {wallReady && <Wall />}

        <p className="wall-out">
          <button
            type="button"
            className="wall-lock"
            onClick={() => { lockAgain(); nav('/home') }}
          >
            Lock it again
          </button>
        </p>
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
