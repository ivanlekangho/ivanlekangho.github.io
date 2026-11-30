import Book from './Book'
import Pages from './Pages'
import { PHONE, useMedia } from '../lib/media'
import type { Attachment } from '../data/portfolio'

/**
 * A document, as a document.
 *
 * What is in it is a book, not a PDF frame. The browser's viewer brings
 * paging, zoom, search and print for free and was what this used first,
 * and it was wrong for one reason that outweighed all of them: it is a
 * grey application pasted into a page made of paper and one red, and it
 * cannot be made to look like the thing it is showing.
 *
 * On a phone it is not a book. Everything the book is built on is a thing
 * a 375px screen does not have: room for two pages, a spine between them,
 * a pointer to turn the leaf with. What that screen does have is a thumb
 * already scrolling, so the document is a column of its pages and you read
 * it the way you read the rest of the site. See components/Pages.
 *
 * Lifted out of DocSheet because the same thing is now wanted in two
 * places: behind a button, where a reader chose to open it, and embedded
 * in a tile's own sheet, where the document is what the tile is for and
 * asking twice was one ask too many.
 */
export default function DocBody({ doc, title }: { doc: Attachment; title: string }) {
  const phone = useMedia(PHONE)
  if (!doc.href) return null

  const label = `${title} — ${doc.label}`
  return (
    <>
      {phone
        ? <Pages href={doc.href} label={label} />
        : <Book href={doc.href} label={label} />}

      {/* One button, and it opens the file rather than saving it: a reader
          who wants it on disk can save it from there, and a reader who only
          wanted to search or print it never has to put a file on their
          machine at all. Two links — "open" beside "download" — made them
          choose between the same thing twice. */}
      <p className="doc-get">
        <a href={doc.href} target="_blank" rel="noreferrer">Download</a>
      </p>
    </>
  )
}
