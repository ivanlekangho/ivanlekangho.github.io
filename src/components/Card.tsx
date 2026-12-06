import Chips from './Chips'
import { lift } from '../lib/lift'
import { away } from '../lib/links'
import Mark from './Mark'
import type { Attachment } from '../data/portfolio'

/**
 * One thing, at a glance.
 *
 * The old version was a paragraph with a border round it: four lines of
 * grey prose at one size, twelve times down a page, which is how a grid of
 * distinct things comes to look like wallpaper. This one is built around
 * the number instead. A metric set at display size is legible from across
 * the room, it differs from card to card, and on this site it is the most
 * trustworthy thing on offer — so it leads, the title follows, and the
 * sentence underneath is one sentence.
 *
 * Featured cards are twice as wide and set their metric twice as large.
 * The variation is the point: an even grid reads as a list, and a list is
 * what we were trying to get away from.
 *
 * `minimal` strips the face back to the number, the organisation and the
 * name of the thing, and sends the sentence and the stack behind the
 * click. On a panel of nine tiles that is the difference between a page
 * you can take in and a page you have to read: the sentence was never the
 * reason anyone clicked, and nine of them stacked up is a wall of grey
 * that makes the nine numbers — the actual content — harder to find.
 */


/**
 * The attachment row — the signal that there is something to open here
 * rather than something to read about.
 *
 * An attachment with no href has not been delivered, and those are shown
 * only while developing. In the built site a missing file leaves no trace,
 * because a greyed-out "Paper" that cannot be opened is worse for a reader
 * than no mention of a paper at all.
 */
export function Attachments({ items }: { items: Attachment[] }) {
  const live = items.filter((a) => a.href)
  const shown = import.meta.env.DEV ? items : live
  if (!shown.length) return null
  return (
    <p className="atts">
      {shown.map((a) =>
        a.href ? (
          <a key={a.label} className="att" href={a.href} {...away(a.href)} onClick={(e) => e.stopPropagation()}>
            <Mark kind={a.kind} />{a.label}
          </a>
        ) : (
          <span key={a.label} className="att is-missing">
            <Mark kind={a.kind} />{a.label}
          </span>
        ),
      )}
    </p>
  )
}

export default function Card({
  kind, when, org, title, line, stack, more, onOpen, href, tint, pending,
  metric, metrics, featured, minimal,
}: {
  kind?: string
  when?: string
  /** The company, school or ensemble. The loudest thing on the card after
   *  the number — it is what a reader scans a portfolio for. */
  org?: string
  title?: string
  line?: string
  stack?: string[]
  /** One of the four tone families, where the title's colour carries
   *  meaning rather than decoration. */
  tint?: string
  /** Says out loud that the description is missing. A card with nothing in
   *  it but a title is four fifths empty space, and empty space reads as a
   *  bug rather than as a gap unless something labels it. */
  pending?: boolean
  metric?: { value: string; label: string }
  metrics?: { value: string; label: string }[]
  featured?: boolean
  /** Face carries the number and the name only; the rest waits behind the
   *  click. */
  minimal?: boolean
  /** The label on the affordance. Its presence is what makes this a button. */
  more?: string
  onOpen?: () => void
  href?: string
}) {
  const cls = [
    'card', featured ? 'card-lead' : '', minimal ? 'card-min' : '',
  ].filter(Boolean).join(' ')
  const inside = (
    <>
      {(kind || when) && (
        <p className="card-eyebrow">
          <span>{kind}</span>
          {when && <span>{when}</span>}
        </p>
      )}
      {org && <p className="card-org">{org}</p>}
      {/* Several figures where one will not do. They sit in a row at the
          metric's own size, because the point is that a reader sees three
          numbers from across the room and opens the tile to find out what
          they are — not that they understand all three first. */}
      {metrics && metrics.length > 0 && (
        <p className="card-metrics">
          {metrics.map((m) => (
            <span key={m.value}>
              <b>{m.value}</b>
              <i>{m.label}</i>
            </span>
          ))}
        </p>
      )}
      {metric && (
        <p className="card-metric">
          <b>{metric.value}</b>
          <span>{metric.label}</span>
        </p>
      )}
      {title && (
        <h4 className="card-title" style={tint ? { color: `var(--${tint}-deep)` } : undefined}>
          {lift(title)}
        </h4>
      )}
      {line && !minimal && <p className="card-line">{line}</p>}
      {stack && stack.length > 0 && !minimal && <Chips items={stack} label="Stack" />}
      {/* Dev only, for the same reason `Todo` is: this is a note from me to
          Ivan, and it was being printed on his portfolio for anyone who
          opened it — "Needs a description" was live under SPOG lab and
          SoyaLab. A card with nothing to say says nothing instead. */}
      {pending && import.meta.env.DEV && <p className="card-pending">Needs a description</p>}
      {/* No attachment row. The documents are buttons inside the sheet
          now — on the card they were 10px chips under the title, which is
          the smallest type on the card carrying the only piece of evidence
          on it. See components/Docs. */}
      <span className="card-foot">
        {more && <span className="card-more">{more}</span>}
      </span>
    </>
  )

  if (onOpen) {
    return (
      <button type="button" className={cls} onClick={onOpen} aria-haspopup="dialog">
        {inside}
      </button>
    )
  }
  if (href) {
    return <a className={cls} href={href} {...away(href)}>{inside}</a>
  }
  return <article className={cls}>{inside}</article>
}
