import DocBody from './DocBody'
import Sheet from './Sheet'
import type { Attachment } from '../data/portfolio'

/**
 * A score, opened where you are standing.
 *
 * These used to be links that threw you into a new tab, which on a page
 * built around listening is the one thing a reader should not have to do:
 * the recording is playing, and leaving the page to look at the music
 * either stops it or buries it behind a tab. So the score comes to the
 * page instead, over the top of it, and closing it puts you back exactly
 * where you were with the sound still running.
 *
 * What is in it is a book rather than a PDF frame, and on a phone a column
 * of pages rather than a book — see components/DocBody, which is the whole
 * of that and is shared with the tiles that embed a document instead of
 * putting it behind a button. A score is a printed object and it opens
 * like one.
 */
export default function DocSheet({
  doc, title, onClose,
}: { doc: Attachment; title: string; onClose: () => void }) {
  return (
    <Sheet onClose={onClose} label={`${title} — ${doc.label}`} wide>
      <p className="sheet-eyebrow">{title}</p>
      <h2 className="sheet-title">{doc.label}</h2>

      <DocBody doc={doc} title={title} />
    </Sheet>
  )
}
