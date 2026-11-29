import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { WALL, type Meme } from '../data/friends'
import { lockAgain } from '../lib/friends'

/**
 * The room behind the portrait.
 *
 * Not in lib/pages, so the bar does not draw it and tools/routes.mjs does
 * not prerender it or put it in the sitemap — which means no crawler is
 * handed the address, and a visit to it by somebody who has not said the
 * word is sent home by App before this ever renders.
 *
 * It is laid out in columns rather than a grid because the cards are
 * different heights and a grid would rule them into rows with air under
 * the short ones. CSS columns do not promise reading order, which on a
 * page of unrelated jokes costs nothing.
 */

/**
 * A clip, with the still as its floor.
 *
 * `preload="metadata"` and nothing more: these cards all render at once,
 * and a wall that fetches every video in full before anybody presses play
 * would cost several megabytes to look at a joke. The poster is a normal
 * image, so what you see before you press play is the still, fetched at
 * image prices.
 *
 * No autoplay. A video that starts itself on a page of four of them is
 * four videos starting themselves.
 *
 * The fallback is not defensive padding. `public/` is not typechecked and
 * nothing fails the build when a clip named here is not actually there —
 * so the one way a missing file shows up is at runtime, in somebody
 * else's browser, as a player that will not play. On `error` this becomes
 * the poster, which is a card with a picture on it rather than a card
 * that looks broken.
 */
function Reel({ m }: { m: Meme }) {
  const [dead, setDead] = useState(false)

  if (dead && m.poster) {
    return <img className="wall-shot" src={m.poster} alt="" style={{ aspectRatio: m.ratio }} />
  }

  return (
    <video
      className="wall-reel"
      src={m.clip}
      poster={m.poster}
      style={{ aspectRatio: m.ratio }}
      controls
      playsInline
      preload="metadata"
      onError={() => setDead(true)}
    />
  )
}

export default function Friends() {
  const nav = useNavigate()

  return (
    <section className="band band-last">
      <div className="shell">
        {/* The greeting and nothing else. The eyebrow and the paragraph
            that were here said, at length, what the reader already knows:
            they are somewhere not everybody gets to be. They had got here
            by clicking a man in the face ten times and typing a word, so
            being told was not news. */}
        <h1 className="h-hero">welcome 🖖</h1>

        <div className="wall">
          {WALL.map((m, i) => (
            <figure className="wall-card" key={m.clip ?? m.src ?? `${m.title ?? m.say ?? ''}${i}`}>
              {m.title && <h2 className="wall-title">{m.title}</h2>}
              {m.clip && <Reel m={m} />}
              {m.src && <img className="wall-shot" src={m.src} alt="" />}
              {(m.say || m.by) && (
                <figcaption className="wall-say">
                  {m.say}
                  {m.by && <span className="wall-by">{m.by}</span>}
                </figcaption>
              )}
            </figure>
          ))}
        </div>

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
    </section>
  )
}
