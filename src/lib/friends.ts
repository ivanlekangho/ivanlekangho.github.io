import { useCallback, useState } from 'react'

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

/* djb2, xor variant. Not a cryptographic hash and not pretending to be —
   see the note above. It is here so the word is not a string constant in
   a file anyone can read, which is a real if small difference. */
function hash(said: string) {
  let x = 5381
  for (const c of said.trim().toLowerCase()) {
    x = (((x << 5) + x) ^ c.codePointAt(0)!) >>> 0
  }
  return x.toString(36)
}

/* Storage throws rather than returning null in a locked-down browser —
   Safari with cookies off, an iframe with no storage access — and an
   easter egg is not worth a white screen. Unlocked for the session,
   then, and the next visit knocks again. */
export function isUnlocked() {
  try { return localStorage.getItem(KEY) === WORD } catch { return false }
}

export function say(said: string) {
  if (hash(said) !== WORD) return false
  try { localStorage.setItem(KEY, WORD) } catch { /* one visit is enough */ }
  return true
}

export function lockAgain() {
  try { localStorage.removeItem(KEY) } catch { /* nothing to forget */ }
}

/**
 * The counter, held by App because the thing that counts (the portrait,
 * inside the Brand) and the thing that appears (the panel) are siblings
 * and neither can own it.
 */
export function useKnock() {
  const [knocks, setKnocks] = useState(0)
  return {
    knocks,
    knock: useCallback(() => setKnocks((n) => n + 1), []),
    forget: useCallback(() => setKnocks(0), []),
  }
}
