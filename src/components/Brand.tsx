import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAlphaHit } from '../lib/alphaHit'

/**
 * The name, which is also the front page.
 *
 * There used to be two of these and the join showed: a full-screen hero
 * with the name set large, and — on every other screen — a separate "Ivan
 * Ho" cell at the left of the bar. Moving between them, one vanished and
 * the other appeared, and because the cell takes width the five labels
 * jumped sideways at the same moment. Two elements pretending to be one
 * thing, badly.
 *
 * So there is one element. It is the front page when it is open and the
 * corner of the bar when it is shut, and it travels between those two
 * states rather than cutting. Clicking it when it is shut opens it again,
 * which is why it is a link to `/` and not a button: it is navigation, it
 * belongs in the back button, and a reader can middle-click it.
 *
 * What animates, and why only these things:
 *
 *   the box        width and height, which is the whole gesture
 *   the name       font-size, from display to label
 *   the red        opacity, so the portrait fades as the box leaves
 *
 * Transitioning a box's width and height is usually the wrong instinct —
 * it relayouts every frame — but there is exactly one of these on the
 * page and nothing inside it reflows except a single line of text, which
 * is a cost worth paying to avoid the alternative. The alternative is a
 * transform-based FLIP, which needs both states measured in JavaScript
 * before every transition and gets the text wrong anyway: a scaled
 * glyph is a blurry glyph at the small end, and this one lands as the
 * site's wordmark.
 *
 * It is a Link in BOTH states, and that is not a detail. The first version
 * rendered a div when open and a Link when shut, which reads as the
 * obvious thing — open, it is the page you are on, so it is not a link
 * anywhere. But React compares element TYPE: div and a are different, so
 * it tore the node out and built a new one on every navigation, and a
 * brand-new element has no previous width to transition from. Every
 * transition property was set correctly and not one of them ever ran.
 * Measured: tagName went DIV to A, the node identity changed, and a data
 * attribute set on the old one was simply gone.
 *
 * So one type, always, and `aria-current` carries what the div was there
 * to say. A wordmark that links home while you are already home is what
 * every site does anyway.
 */
type Spark = {
  id: number
  /** Where on the red it started, in pixels from the portrait's corner. */
  x: number; y: number
  /** Where it goes, and how it turns on the way. */
  dx: number; dy: number; rot: number
  size: number; delay: number; life: number
}

let seq = 0

/**
 * A handful of stars off the point of the click, more of them the longer
 * the streak runs.
 *
 * The count is the whole feedback mechanism. Nothing on this page says
 * "keep clicking" — the stars getting denser is the only thing that tells
 * you the clicks are being counted and that you are getting somewhere,
 * and because the streak expires with the window (lib/friends) the
 * density is also an honest readout of how much time is left. Stop for
 * three seconds and you are back to four stars, which is the page telling
 * you so without a word.
 */
function burst(x: number, y: number, streak: number): Spark[] {
  const n = Math.min(4 + streak * 2, 26)
  return Array.from({ length: n }, () => {
    /* Biased upward. Stars that fall out of the bottom of the frame read
       as debris; stars that rise read as a flourish. */
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5
    const reach = 40 + Math.random() * (60 + streak * 7)
    return {
      id: seq++,
      x, y,
      dx: Math.cos(a) * reach,
      dy: Math.sin(a) * reach,
      rot: (Math.random() - 0.5) * 260,
      size: 7 + Math.random() * 11,
      delay: Math.random() * 90,
      life: 620 + Math.random() * 380,
    }
  })
}

export default function Brand({
  open,
  onKnock,
  knocks = 0,
  asking = false,
}: { open: boolean; onKnock?: () => void; knocks?: number; asking?: boolean }) {
  /**
   * True while the box is travelling between its two states.
   *
   * MEASURED, not guessed at: 250ms into the 900ms journey the centre of
   * the screen is still `.brand-shot`, inside this `<a>`, which points at
   * /home. So a stray click anywhere in the middle of the screen while the
   * page was opening navigated straight back to the page being left —
   * reached /peepeepoopoo, clicked once, ended on /home.
   *
   * The fix is this element and no other. Freezing every click for a fixed
   * time would block the page you have just arrived at, and would guess a
   * duration that is wrong on a slow device; shortening the transition
   * would trade the nicest thing on the site for a workaround and would
   * not even fix it, since a smaller link is still a link.
   *
   * Cleared by `transitionend` rather than by a timer, so it matches what
   * actually happened — with a timer only as a backstop, because a
   * transition that is interrupted never fires one, and reduced motion
   * makes it 1ms.
   */
  const [moving, setMoving] = useState(false)
  const settle = useRef(0)
  const first = useRef(true)

  useEffect(() => {
    /* Not on the first render: arriving on a page is not travelling to
       it, and locking the name for a second on load would be a bug of its
       own. */
    if (first.current) { first.current = false; return }
    setMoving(true)
    window.clearTimeout(settle.current)
    settle.current = window.setTimeout(() => setMoving(false), 1200)
    return () => window.clearTimeout(settle.current)
  }, [open])

  const [sparks, setSparks] = useState<Spark[]>([])
  const hitsHim = useAlphaHit('/ivan-ho.webp')
  const portraitEl = useRef<HTMLImageElement>(null)
  const timers = useRef<number[]>([])

  useEffect(() => () => { timers.current.forEach(window.clearTimeout) }, [])

  /* The streak resetting takes its stars with it, so the frame is not
     still glittering from a run that has already lapsed. */
  useEffect(() => { if (knocks === 0) setSparks([]) }, [knocks])

  const sparkle = useCallback((x: number, y: number) => {
    const made = burst(x, y, knocks)
    setSparks((all) => [...all, ...made])
    const longest = Math.max(...made.map((s) => s.delay + s.life)) + 60
    timers.current.push(window.setTimeout(() => {
      const ids = new Set(made.map((s) => s.id))
      setSparks((all) => all.filter((s) => !ids.has(s.id)))
    }, longest))
  }, [knocks])

  /* The back door (lib/friends). Only while the portrait is the front
     page: shut, this span is a fading 3.5rem sliver of red and a click on
     it is somebody aiming at the wordmark, which must still navigate.

     preventDefault, not stopPropagation. The Link's own handler is on the
     <a> this span sits inside, and react-router checks defaultPrevented
     before it navigates — so this cancels the no-op trip to the page we
     are already on while leaving the event free to bubble, which is what
     React needs to run the handler at all. It is cancelled for a miss as
     well as a hit: landing on bare red should do nothing at all, and
     "nothing" includes not pushing a duplicate history entry that makes
     the back button appear broken.

     It stays aria-hidden and it gets no keyboard path. That is the one
     place on this site where unreachable is correct: the portrait is
     decorative, a screen reader is already told so, and an easter egg
     announced by assistive technology is not an easter egg. Nothing is
     behind it that is not also reachable by being told the word. */
  const portrait = (e: React.MouseEvent<HTMLSpanElement>) => {
    if (!open || !onKnock) return
    e.preventDefault()

    /* Not while the panel is up. The veil is over the top of this and
       takes the clicks itself, so this is belt and braces — but a burst
       of stars behind a password field would be answering a question
       nobody is asking any more. */
    if (asking) return

    /* Him, not the red around him. The photograph is a cut-out and its
       rectangle is mostly empty (lib/alphaHit), so the rectangle is not
       the target — he is. A click on bare red is not a knock and throws
       nothing, which also makes the stars an honest readout: if it did
       not sparkle, it did not count. */
    const img = portraitEl.current
    if (!img || !hitsHim(img, e.clientX, e.clientY)) return

    const box = e.currentTarget.getBoundingClientRect()
    sparkle(e.clientX - box.left, e.clientY - box.top)

    /* The Web Animations API rather than a class and a keyframe, because
       this has to restart on every click and a CSS animation only starts
       when an element acquires it. Toggling a class means a remove, a
       forced reflow and a re-add; `animate()` just runs again, and a
       second call while the first is still going replaces it cleanly.

       translateX(-50%) is carried through every keyframe. It is not
       decoration — it is what centres the portrait, and a keyframe that
       drops it would throw the photograph half its width to the right
       for the length of the wobble. */
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      img.animate(
        [
          { transform: 'translateX(-50%) rotate(0deg) scale(1)' },
          { transform: 'translateX(-50%) rotate(-1.7deg) scale(1.014)' },
          { transform: 'translateX(-50%) rotate(1.4deg) scale(1.009)' },
          { transform: 'translateX(-50%) rotate(-0.6deg) scale(1.004)' },
          { transform: 'translateX(-50%) rotate(0deg) scale(1)' },
        ],
        { duration: 440, easing: 'cubic-bezier(0.34, 1.1, 0.64, 1)' },
      )
    }

    onKnock()
  }

  const inner = (
    <>
      <span className="brand-word">Ivan Ho</span>
      <span className="brand-shot" aria-hidden="true" onClick={portrait}>
        <img ref={portraitEl} src="/ivan-ho.webp" alt="" className="brand-portrait" />
        {sparks.length > 0 && (
          <span className="sparks">
            {sparks.map((s) => (
              <span
                key={s.id}
                className="spark"
                style={{
                  '--sx': `${s.x}px`,
                  '--sy': `${s.y}px`,
                  '--dx': `${s.dx}px`,
                  '--dy': `${s.dy}px`,
                  '--rot': `${s.rot}deg`,
                  '--sz': `${s.size}px`,
                  animationDelay: `${s.delay}ms`,
                  animationDuration: `${s.life}ms`,
                } as React.CSSProperties}
              />
            ))}
          </span>
        )}
      </span>
    </>
  )

  return (
    <Link
      to="/home"
      className={[
        'brand',
        open ? 'is-open' : 'is-shut',
        moving ? 'is-moving' : '',
      ].filter(Boolean).join(' ')}
      onTransitionEnd={(e) => {
        /* width and height both fire; either arriving means the journey is
           over, and the target check keeps a child's transition from
           clearing it early. */
        if (e.target === e.currentTarget) setMoving(false)
      }}
      aria-label="Ivan Ho — home"
      aria-current={open ? 'page' : undefined}
    >
      {inner}
    </Link>
  )
}
