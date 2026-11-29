import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * The back door.
 *
 * Ten clicks on the portrait on the front page, then a word, and you are
 * on a page the bar does not offer and the sitemap does not list.
 *
 * READ THIS BEFORE YOU PUT ANYTHING ON THAT PAGE. This is a latch, not a
 * lock, and the difference matters. Everything here ships to the browser:
 * the route, the number ten, this file. The word itself is stored as a
 * hash rather than as itself, which means it is not sitting in the bundle
 * for anyone who thinks to search it — but the function that makes the
 * hash is three lines above, the candidate space is "things Ivan's friends
 * would guess", and anyone who actually wants in gets in. What it stops is
 * the accident: a stranger scrolling past, a crawler, somebody who views
 * source out of idle curiosity.
 *
 * So the page may hold things that are private the way an inside joke is
 * private. It may not hold anything that is private the way an address is
 * private. Nothing about a person who has not agreed to be on it.
 */

const KEY = 'ivan.friends'
const WORD = '14v8hsc'

/** How many times you have to click Ivan in the face. */
export const KNOCKS = 10

/** And how long you have to do it in. A streak that goes quiet for this
 *  long is over, and the next click is the first of a new one — so an
 *  idle hand resting on the portrait never adds up to the secret. */
export const WINDOW = 2500

/* djb2, xor variant. Not a cryptographic hash and not pretending to be —
   see the note above. It is here so the word is not a string constant in
   a file anyone can read, which is a real if small difference.
   
   Letters and digits only, lowercased. A phone keyboard capitalises the
   first letter, offers to autocorrect, and will happily put a space on
   the end; a password manager can leave whitespace behind. None of that
   is somebody getting the word wrong, and a joke page that rejects
   `Iloveivan ` is a joke page nobody gets into. */
function hash(said: string) {
  let x = 5381
  for (const c of said.toLowerCase().replace(/[^a-z0-9]/g, '')) {
    x = (((x << 5) + x) ^ c.codePointAt(0)!) >>> 0
  }
  return x.toString(36)
}

/* Written twice, and either one counts.
   
   localStorage on its own was losing people on reload — not here, where a
   hard reload of the live page kept it, but somewhere, and the failure
   modes all look the same from the outside. Safari's tracking prevention
   evicts script storage for sites you have not visited in a while; private
   windows scope it to the tab or refuse the write outright; a privacy
   extension can clear it on navigation. Every one of those throws or
   quietly empties, and both are swallowed here, so the first anyone knows
   is being asked for the word again.
   
   A cookie fails differently. It survives some of what clears
   localStorage, localStorage survives some of what blocks cookies, and
   neither is load-bearing on its own — this is a joke page, not a session.
   Writing both roughly halves the chance of being forgotten.
   
   Not `Secure` on http, or the dev server could never set it at all. */
function cookie() {
  try {
    return document.cookie
      .split('; ')
      .find((c) => c.startsWith(`${KEY}=`))
      ?.slice(KEY.length + 1)
  } catch { return undefined }
}

export function isUnlocked() {
  try { if (localStorage.getItem(KEY) === WORD) return true } catch { /* blocked */ }
  return cookie() === WORD
}

export function say(said: string) {
  if (hash(said) !== WORD) return false
  try { localStorage.setItem(KEY, WORD) } catch { /* the cookie may still land */ }
  try {
    const secure = location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${KEY}=${WORD}; path=/; max-age=31536000; SameSite=Lax${secure}`
  } catch { /* one visit is enough */ }
  return true
}

export function lockAgain() {
  try { localStorage.removeItem(KEY) } catch { /* nothing to forget */ }
  try { document.cookie = `${KEY}=; path=/; max-age=0; SameSite=Lax` } catch { /* already gone */ }
}

/**
 * The counter, held by App because the thing that counts (the portrait,
 * inside the Brand) and the thing that appears (the panel) are siblings
 * and neither can own it.
 *
 * Ten clicks inside one WINDOW, timed from the first of them, not from
 * the last — so it is a burst of hammering rather than ten clicks spread
 * across an afternoon. The streak expires on a timer as well as on the
 * arithmetic, because the count is also what drives the stars, and a
 * reader who taps four times and wanders off should get four stars again
 * next time and not five.
 *
 * The count lives in a ref with the state mirroring it. The ref is what
 * the next click reads, which keeps the whole decision — is this a new
 * streak, is it the tenth, should the expiry still be armed — in one
 * place and out of a state updater, where it would have to be pure and
 * would run twice under StrictMode.
 */
export function useKnock() {
  const [knocks, setKnocks] = useState(0)
  const count = useRef(0)
  const first = useRef(0)
  const expiry = useRef<number | undefined>(undefined)

  const forget = useCallback(() => {
    window.clearTimeout(expiry.current)
    count.current = 0
    first.current = 0
    setKnocks(0)
  }, [])

  const knock = useCallback(() => {
    const now = performance.now()
    const fresh = count.current === 0 || now - first.current > WINDOW
    if (fresh) first.current = now

    const next = fresh ? 1 : count.current + 1
    count.current = next
    setKnocks(next)

    /* Disarmed on the tenth. The panel is up by then, and an expiry that
       still fired would close it under the reader mid-word. */
    window.clearTimeout(expiry.current)
    if (next < KNOCKS) {
      expiry.current = window.setTimeout(forget, Math.max(WINDOW - (now - first.current), 0))
    }
  }, [forget])

  useEffect(() => () => window.clearTimeout(expiry.current), [])

  return { knocks, knock, forget }
}
