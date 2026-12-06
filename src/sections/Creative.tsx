import { useRef, useState } from 'react'
import Player from '../components/Player'
import Youtube, { type Seekable } from '../components/Youtube'
import WorkGrid from '../components/WorkGrid'
import Chapters, { type Chapter } from '../components/Chapters'
import Docs from '../components/Docs'
import Terminal from '../components/tone/Terminal'
import { KINGS_MUSIC, MUSIC, WORKS, type Work } from '../data/portfolio'

/**
 * Creative — two things you can hear, and one you can watch.
 *
 * This section used to be seven cards, each a sentence about a thing that
 * happened. The difference between a card saying "a setting for lower-voice
 * choir on a German text" and three minutes of the choir singing it is the
 * difference between a portfolio and a CV, and every card on this site is
 * at best the first of those.
 *
 * So the composition and the performance come first and come whole: the
 * recording on the page, the programme beside it, the score behind a link
 * for anyone who wants to check the claim. The ensembles and the
 * instruments follow as a list, which is all they ever were.
 */

/**
 * The score, offered properly.
 *
 * It was a row of small chips under the prose, at the size this site uses
 * for a filename — which is the wrong size for the only piece of evidence
 * on the card. A reader who has just listened to three minutes of a choir
 * is being asked one question, "do you want to see the music", and the
 * control for it should be the second loudest thing in the block after the
 * play button. So both the score and the research report are filled in the
 * red: a report on an extended performance is not a footnote to it, it is
 * the part that says what the player was thinking, and on this site that
 * is the half nobody else publishes.
 */
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/**
 * The programme, as a way in.
 *
 * A recital of five movements is not one seventeen-minute object, and a
 * reader who wants the Habañera should not have to hunt for it with a
 * scrub bar. Every movement is a button carrying its own start, and the
 * one currently sounding is marked — so the list is both the contents and
 * the position indicator, which is what a programme in your hand does
 * while you sit in the room.
 */
function Programme({
  works, now, onSeek,
}: {
  works: NonNullable<Work['programme']>
  now: number
  onSeek: (t: number) => void
}) {
  /* The movement under way is the last one that has started. Computed from
     the flattened list rather than per work, because the works run on from
     one another without a gap. */
  const all = works.flatMap((w) => w.movements ?? [])
  const live = all.reduce<number | null>((best, m) => (now + 0.25 >= m.at ? m.at : best), null)

  /* The first movement starts at 0, so the mark is on it before the film
     has been touched — which is the point: a reader has to be able to see
     that the list tracks the film before they have any reason to believe
     it does. The mark is the invitation, not a reward for pressing play. */

  return (
    <>
      <ol className="programme">
        {works.map((w) => (
          <li key={w.work}>
            <p className="programme-work">{w.work}</p>
            <p className="programme-by">{w.composer}</p>
            {w.movements && (
              <ul className="movements">
                {w.movements.map((m) => (
                  <li key={m.title}>
                    <button
                      type="button"
                      className={live === m.at ? 'mvt is-live' : 'mvt'}
                      onClick={() => onSeek(m.at)}
                      aria-current={live === m.at ? 'true' : undefined}
                      /* The visible row reads "0:00  II. Modéré", which out
                         of context is a time and a title and no verb. */
                      aria-label={`Jump to ${m.title}, at ${clock(m.at)}`}
                    >
                      <span className="mvt-at">{clock(m.at)}</span>
                      <span className="mvt-title">{m.title}</span>
                      <span className="mvt-go" aria-hidden="true">
                        <svg viewBox="0 0 24 24">
                          <path d="M8 5v14l11-7z" fill="currentColor" />
                        </svg>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </>
  )
}

/** A still that shows a marked slot rather than a broken image icon. */
function Still({ photo }: { photo: NonNullable<Work['photo']> }) {
  const [missing, setMissing] = useState(false)
  if (missing) {
    return (
      <figure className="work-photo">
        <div className="photo-slot">
          <p>Photograph</p>
          <p className="exhibit-note">public{photo.src}</p>
        </div>
        <figcaption>{photo.caption}</figcaption>
      </figure>
    )
  }
  return (
    /* No stock disclosure any more: Ivan has licensed the photograph, so
       the thing the hover existed to admit is no longer true.
    
       NOT lazy, and `width`/`height` are declared. Lazy-loaded it never
       appeared at all: the picture sits well down a chapter's inner
       scroller, so it is far outside the document viewport the lazy loader
       measures against, and with no intrinsic size declared the element
       collapsed to 2px — measured, 492x2 with `loaded: false`. So the
       layout left no room for it and the fetch never fired. It is 77KB on a
       page a reader has deliberately opened; the attributes reserve its box
       whether or not the bytes have arrived. */
    <figure className="work-photo">
      <img src={photo.src} alt={photo.caption || ''}
        width={photo.width} height={photo.height}
        onError={() => setMissing(true)} />
      {photo.caption && <figcaption>{photo.caption}</figcaption>}
    </figure>
  )
}

function Stage({ work }: { work: Work }) {
  const media = useRef<HTMLMediaElement | null>(null)
  const film = useRef<Seekable | null>(null)
  const [now, setNow] = useState(0)

  /** Jump there and start, because clicking a movement means "play this".
   *  Whichever of the two is carrying this work answers. */
  const seek = (t: number) => {
    if (film.current) { film.current.seek(t); setNow(t); return }
    const m = media.current
    if (!m) return
    m.currentTime = t
    setNow(t)
    void m.play().catch(() => {})
  }

  /* The photograph and the bar that plays the piece in it are one object
     when the photograph is the recording's own face: Introduction and
     Rondo is an audio file with a picture of the quintet that played it,
     and the bar sitting ABOVE that picture read as a bar belonging to
     nothing, with a photograph loose underneath. Abendlied is the other
     case and must not be caught by this — it has a film of itself, and
     its photograph is a second document that belongs after the film, not
     a face for it. So: a photograph moves up and the bar locks to its
     bottom edge only where there is a self-hosted recording and no film.*/
  const sleeve = !!work.photo && !!work.media?.src && !work.media?.youtube

  return (
    <article className="work" data-reveal>
      <header className="work-head">
        {/* The year, and only the year. This read "COMPOSITION 2023" — but
            the chapter is already called Composition and the rail already
            says so, so the word was the third time a reader was told. The
            date is the one fact in that line they did not already have. */}
        <p className="work-kind"><span className="work-when">{work.when}</span></p>
        <h3 className="work-title">{work.title}</h3>
      </header>

      <div className="work-body">
        {/* The picture sits above the bar that drives it — the video for
            the recital, the photograph for Abendlied, which has no moving
            picture of itself but has the hall it was sung in. Same shape
            either way: look at the thing, then the controls under it. */}
        <div className="work-media">

          {work.media?.youtube && (
            <Youtube id={work.media.youtube} label={work.media.label}
              portrait={work.media.portrait} handle={film} onTime={setNow} />
          )}
          {work.media?.src && (
            sleeve && work.photo ? (
              <div className="work-sleeve">
                <Still photo={work.photo} />
                <Player
                  src={work.media.src}
                  kind={work.media.kind}
                  film={work.media.film}
                  end={work.media.end}
                  label={work.media.label}
                  mediaRef={media}
                  onTime={setNow}
                />
              </div>
            ) : (
              <Player
                src={work.media.src}
                kind={work.media.kind}
                film={work.media.film}
                end={work.media.end}
                label={work.media.label}
                mediaRef={media}
                onTime={setNow}
              />
            )
          )}
          {work.media?.caption && (
            <p className="media-caption">{work.media.caption}</p>
          )}

          {/* The photograph is not the work's poster. Abendlied's film is
              upright and the hall it was sung in is a wide shot, so using
              one as the other's poster changes the frame's shape the moment
              the metadata lands. It sits under the transport instead, where
              it is a second document rather than a stand-in for the first. */}
          {work.photo && !sleeve && <Still photo={work.photo} />}
        </div>

        <div className="work-aside">
          {work.honour && (
            <p className="work-honour">
              <b>{work.honour.award}</b>
              <span>{work.honour.where}</span>
            </p>
          )}
          {work.note && <p className="work-note">{work.note}</p>}

          {work.programme && (
            <Programme works={work.programme} now={now} onSeek={seek} />
          )}

          {work.docs && <Docs docs={work.docs} title={work.title} />}
        </div>
      </div>
    </article>
  )
}

export default function Creative() {
  const compositions = WORKS.filter((w) => w.kind === 'Composition')
  const performances = WORKS.filter((w) => w.kind === 'Performance')

  /**
   * The tone generator, kept off the public site.
   *
   * Ivan wants to keep iterating on it, so it is a chapter only while the
   * site is being worked on: `npm run dev` shows it, the build does not.
   * Not an unlinked route, which is the obvious alternative and the wrong
   * one — an unlinked page on a live site is still a public page, as the
   * draft log post was until an hour ago. "Not public facing" has to mean
   * not shipped.
   */
  const TONE: Chapter = {
      id: 'tone',
      label: 'Tone',
      body: (
        <>
          <h2 className="chapter-head is-strong" data-reveal>Tone</h2>
          <p className="chapter-lede" data-reveal>
            Type a chord, or play one on the keyboard. Nothing here is a
            lookup: the ratios come from the pitches, the frequencies come
            from the pitches and the tuning you pick, the curve is the sum of
            one sine per frequency, and the sound is the same sines. Change
            the tuning and all of it changes at once, which is the only way
            to make four cents visible.
          </p>
          <div className="tone-bench" data-reveal>
            <Terminal />
          </div>
        </>
      ),
    }

  const chapters: Chapter[] = [
    {
      id: 'composition',
      label: 'Composition',
      body: (
        <>
          {/* The word itself, big and black. It was a small red eyebrow over
              a light sentence ("Written for people I knew"), which made the
              name of the section the quietest thing on the screen and the
              sentence the loudest. */}
          <h2 className="chapter-head is-strong" data-reveal>Composition</h2>
          <div className="works">
            {compositions.map((w) => <Stage key={w.id} work={w} />)}
          </div>
        </>
      ),
    },
    {
      id: 'performance',
      label: 'Performance',
      body: (
        <>
          <h2 className="chapter-head is-strong" data-reveal>Performance</h2>
          <div className="works">
            {performances.map((w) => <Stage key={w.id} work={w} />)}
          </div>
        </>
      ),
    },
    /* Dev only. See the note on TONE above. */
    ...(import.meta.env.DEV ? [TONE] : []),
    {
      id: 'ensembles',
      label: 'Ensembles',
      body: (
        <>
          <h2 className="chapter-head is-strong" data-reveal>Ensembles</h2>
          <WorkGrid items={MUSIC} stack minimal />

          {/* School music under its own heading, because five years of it
              sorted by instrument is a different list from the two current
              roles above and was reading as more of the same. */}
          <h3 className="works-sub" data-reveal>King’s College</h3>
          {/* Not `minimal`: these have no metric, so without their one
              line they are an eyebrow and a title in an empty box. */}
          <WorkGrid items={KINGS_MUSIC} tight />
        </>
      ),
    },
  ]

  return (
    <Chapters
      title="Composer and Performer"
      /* Read it as one sentence running on from the title, because that is
         how it is set and how it will be read: "Composer and performer, for
         voice, strings, woodwind and piano, in ensemble and alone."

         The prepositions were the other way round in the draft — "in" the
         instruments and "for" the ensembles — and that is the whole reason
         it sounded wrong. You write FOR an instrument and play IN an
         ensemble. "Alone" rather than "solo" for the same reason: the line
         beside it is a plural noun, and "solo" next to "ensembles" is an
         adjective doing a noun's job. */
      subtitle={
        <>
          <span className="sub-lead">for Voice, Strings, Woodwind, and Piano</span>
          <span>in Ensemble and Solo</span>
        </>
      }
      chapters={chapters}
    />
  )
}
