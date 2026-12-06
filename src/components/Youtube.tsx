import { useEffect, useRef, useState } from 'react'

/**
 * A film hosted somewhere that can stream it.
 *
 * The two performance videos were self-hosted and could not be: GitHub
 * Pages serves one fixed file at one quality, so a seventeen-minute recital
 * meant either 284MB at 480p or a 32MB file whose audio was 16kHz. Hosted,
 * they stream adaptively and cost the repository nothing.
 *
 * The price is this player instead of the site's own transport. That is a
 * real loss and it is the right trade: a reader gets quality, fullscreen,
 * captions and a seek bar that works on a phone, and the one thing the
 * custom bar did that mattered — jumping to a movement — is kept, because
 * the IFrame API can seek.
 *
 * `youtube-nocookie.com` and `enablejsapi` are both deliberate: the first
 * so a visitor who only reads the page is not handed a tracking cookie by
 * it, the second so the programme list can still drive the film.
 *
 * NOTHING HERE LOADS UNTIL IT IS ASKED FOR, and that is the whole of the
 * second half of this file. One of these used to be a player the moment
 * the page existed. Then Performance went from one film to five, and
 * /creative was booting SIX YouTube players on load — measured, with not
 * one of them on screen, because the chapters are a sticky stack and only
 * one chapter is ever visible. A player is not an image. It is a whole
 * browsing context with its own script engine, its own network stack and
 * tens of megabytes of its own, times six, every time anybody opened the
 * page. The host page's frame rate never showed it, because each one runs
 * in its own process; what showed it was the machine.
 *
 * So what renders first is a still and a play button, and the player is
 * built on the click. Which is also, incidentally, what the no-cookie
 * domain was reaching for: a visitor who only reads the page now fetches
 * one image from Google rather than running Google's player.
 */

/* The API script is global and must be added exactly once, however many
   films end up on a page — and it is not fetched at all until the first
   reader wakes the first film. */
let apiReady: Promise<void> | null = null
function loadApi(): Promise<void> {
  if (apiReady) return apiReady
  apiReady = new Promise((resolve) => {
    const w = window as unknown as Record<string, unknown>
    if (w.YT && (w.YT as { Player?: unknown }).Player) { resolve(); return }
    w.onYouTubeIframeAPIReady = () => resolve()
    const s = document.createElement('script')
    s.src = 'https://www.youtube.com/iframe_api'
    document.head.appendChild(s)
  })
  return apiReady
}

type Player = {
  seekTo: (s: number, allowSeekAhead: boolean) => void
  playVideo: () => void
  pauseVideo: () => void
  getCurrentTime: () => number
  destroy: () => void
}

export type Seekable = { seek: (t: number) => void }

export default function Youtube({
  id, label, handle, onTime, portrait,
}: {
  id: string
  label: string
  /** Filmed upright. The frame takes 9:16 instead of 16:9 — a hosted film
   *  reports no size of its own, so it has to be told. */
  portrait?: boolean
  /** Handed in when something outside needs to seek this — the programme
   *  list, which jumps to a movement. */
  handle?: React.MutableRefObject<Seekable | null>
  /**
   * Where it has got to, a couple of times a second.
   *
   * A hosted player fires no timeupdate, so the only way the programme list
   * can keep marking the movement actually sounding is to ask. Polled
   * rather than subscribed, and only while it is playing — a poll that runs
   * against a paused film is a timer burning for nothing.
   */
  onTime?: (t: number) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const player = useRef<Player | null>(null)
  const tick = useRef(0)
  /** False until a reader asks for this film. See the note at the top. */
  const [live, setLive] = useState(false)
  /** A seek asked for before there was anything to seek, replayed on ready. */
  const queued = useRef<number | null>(null)

  /* The programme list must keep working on a film that has not been built
     yet: pressing a movement means "play this", and the honest answer to
     that is to wake the player and go there, not to do nothing. */
  useEffect(() => {
    if (!handle || live) return
    handle.current = { seek: (t: number) => { queued.current = t; setLive(true) } }
    return () => { handle.current = null }
  }, [handle, live])

  useEffect(() => {
    if (!live) return
    let dead = false
    void loadApi().then(() => {
      if (dead || !host.current) return
      const YT = (window as unknown as { YT: { Player: new (el: Element, o: unknown) => Player } }).YT
      player.current = new YT.Player(host.current, {
        videoId: id,
        /* The API builds its iframe against youtube.com unless told
           otherwise, so the no-cookie domain has to be asked for here and
           not merely hoped for — checked by reading the iframe's src back,
           which is how the first version was caught claiming it. */
        host: 'https://www.youtube-nocookie.com',
        /* autoplay, because the click that got here WAS the press of a
           play button. Making a reader press play twice to start one film
           is the tax a lazily-built player must not charge. */
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1, autoplay: 1 },
        events: {
          onStateChange: (e: { data: number }) => {
            /* 1 is PLAYING. The API's own enum is not worth importing for
               one number. */
            window.clearInterval(tick.current)
            if (e.data === 1 && onTime) {
              tick.current = window.setInterval(() => {
                const t = player.current?.getCurrentTime()
                if (typeof t === 'number') onTime(t)
              }, 400)
            }
          },
          onReady: () => {
            if (handle) {
              handle.current = {
                seek: (t: number) => {
                  player.current?.seekTo(t, true)
                  player.current?.playVideo()
                },
              }
            }
            const q = queued.current
            if (q !== null) {
              queued.current = null
              player.current?.seekTo(q, true)
            }
            player.current?.playVideo()
          },
        },
      })
    })
    return () => {
      dead = true
      window.clearInterval(tick.current)
      if (handle) handle.current = null
      player.current?.destroy()
      player.current = null
    }
    /* onTime is a fresh closure on every render of the parent; depending on
       it would tear the player down and rebuild it several times a second. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, handle, live])

  const frame = portrait ? 'reel-frame is-portrait' : 'reel-frame'

  if (!live) {
    /* hqdefault is the one still that exists for every film ever uploaded —
       maxresdefault 404s on anything that was not posted at 1080p, and a
       missing poster is worse than a soft one. It is 4:3 with the picture
       letterboxed inside it, so `object-fit: cover` crops back to the
       picture rather than framing the black bars. */
    return (
      <div className={frame}>
        <button
          type="button"
          className="reel-wake"
          onClick={() => setLive(true)}
          aria-label={`Play ${label}`}
        >
          <img
            src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`}
            alt=""
            loading="lazy"
            decoding="async"
          />
          <span className="reel-play" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="28" height="28" focusable="false">
              <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
            </svg>
          </span>
        </button>
      </div>
    )
  }

  return (
    <div className={frame}>
      <div ref={host} className="reel-yt" title={label} />
    </div>
  )
}
