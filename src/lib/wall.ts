import { useCallback, useEffect, useRef, useState } from 'react'
import { WALL_KEY, WALL_URL } from '../data/wall'

/**
 * The comment wall: who you are, and what everybody said.
 *
 * Accounts are Supabase's own. An email and a password go to its auth
 * endpoint, which hashes the password with bcrypt and keeps it in a schema
 * this key cannot read; what comes back is a signed token with an expiry.
 * Nothing in this file can see a password, including at the moment of
 * typing it — it is handed to fetch and never kept.
 *
 * That is also what makes the database rules real. Every request carries
 * the token, Postgres verifies it and knows who is asking, and the
 * policies in supabase/schema.sql are written against that rather than
 * against a secret the page promises to have checked. A forged request
 * fails because the signature does not verify.
 *
 * The username is unique too, but the IDENTITY is the email: two people
 * cannot take the same address, and the username collision is caught by
 * the trigger that makes the profile row, inside the signup transaction,
 * so a failed name leaves no half-made account behind.
 */

const KEY = 'ivan.wall'
const MOD_OFF = 'ivan.wall.modoff'

export type Person = {
  id: string
  /** Fixed for ever. What a login and a mention resolve to. */
  username: string
  /** The one on the card. Changeable, and unique, because you can sign in
   *  with it — see wall_email_for in the schema. */
  display: string
  bio: string
  avatar: string
  is_mod: boolean
  /**
   * Whether a moderator has let them in.
   *
   * False is a whole account that can sign in and do nothing else — see
   * the bouncer section of supabase/schema.sql. Everyone an ordinary
   * member can see is true by definition, because the policy hides the
   * rest; a moderator sees the queue.
   */
  approved: boolean
  /** The sum of every vote on everything they have flooted. */
  karma: number
}

export type Note = {
  id: number
  author: string
  username: string
  display: string
  body: string
  posted: string
  avatar: string
  bio: string
  is_mod: boolean
  /** The moderator who rewrote it, by name, where one did. */
  edited_by: string | null
  /** When it was rewritten. */
  edited_at: string | null
  /** Votes plus whatever a moderator has added. */
  karma: number
  /** The moderator's part of it, shown only on the desk. */
  karma_fudge: number
  refloots: number
  comments: number
  /** Set when this floot is a refloot of another. */
  refloot_of: number | null
  quoted_body: string | null
  quoted_username: string | null
  quoted_display: string | null
  quoted_avatar: string | null
}

/**
 * A floot somebody deleted.
 *
 * Thinner than a Note on purpose: the bin is a list to read and decide
 * about, not a timeline to use, so there is no karma, no refloot and
 * nothing to vote on. `comments` is here because it is the one number
 * that changes the decision — restoring a floot with eleven replies under
 * it is not the same act as restoring one with none.
 */
export type Binned = {
  id: number
  reply_to: number | null
  refloot_of: number | null
  body: string
  posted: string
  author: string
  username: string
  display: string
  avatar: string
  is_mod: boolean
  binned_at: string
  /** Who put it there — the author themselves, usually. */
  binned_by_display: string | null
  comments: number
}

type Session = { access_token: string; refresh_token: string; expires_at: number }

/** A friend request, in the direction it was asked. */
export type Bond = { asker: string; asked: string; yes: boolean; at: string }

export type Dm = {
  id: number; sender: string; getter: string; body: string; sent: string
  /** The moderator who rewrote it, where one did. Stamped by the database. */
  edited_by: string | null
  edited_at: string | null
  /** The moderator who sent it as somebody else. Also stamped. */
  forged_by: string | null
}

/** A version a floot or a message used to have. */
export type Version = {
  id: number
  kind: 'note' | 'dm'
  thing: number
  was: string
  at: string
  username: string | null
  display: string | null
}

export type Voter = {
  note_id: number; at: string; voter: string; vote: 1 | -1
  username: string; display: string; avatar: string
}

export type Comment = {
  id: number; reply_to: number; body: string; posted: string; author: string
  username: string; display: string; avatar: string; is_mod: boolean
  edited_by: string | null
  edited_at: string | null
  /** Votes plus whatever a moderator has added, same as a floot. */
  karma: number
  karma_fudge: number
}

/* ------------------------------------------------------------ session */

function stored(): Session | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Session) : null
  } catch { return null }
}

function keep(s: Session | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s))
    else localStorage.removeItem(KEY)
  } catch { /* a locked-down browser is signed in for one visit */ }
}

function asSession(json: {
  access_token: string; refresh_token: string; expires_in: number
}): Session {
  return {
    access_token: json.access_token,
    refresh_token: json.refresh_token,
    /* A minute of slack, so a request is never sent with a token that
       expires while it is in flight. */
    expires_at: Date.now() + (json.expires_in - 60) * 1000,
  }
}

async function auth(path: string, body: unknown) {
  const res = await fetch(`${WALL_URL}/auth/v1/${path}`, {
    method: 'POST',
    headers: { apikey: WALL_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(
      (json as { msg?: string; error_description?: string; message?: string }).msg
      ?? (json as { error_description?: string }).error_description
      ?? (json as { message?: string }).message
      ?? `signin failed (${res.status})`,
    )
  }
  return json
}

/**
 * Why a request failed, in words somebody can act on.
 *
 * The browser's own wording for "this never left the machine" is useless
 * to a reader: Chrome says `Failed to fetch`, Safari `Load failed`,
 * Firefox `NetworkError when attempting to fetch resource`. None of them
 * name a cause, and on a page whose entire database lives on another
 * origin the cause is nearly always something between the two — a
 * content blocker, a school or office network, a captive portal.
 *
 * Worth saying because it was reported as the site being broken, by
 * somebody who could not have known the difference.
 */
function why(e: unknown) {
  const said = e instanceof Error ? e.message : String(e)
  if (/failed to fetch|load failed|networkerror|network request failed/i.test(said)) {
    return 'cannot reach the database at all — an ad or content blocker is the'
      + ' usual reason, otherwise the network you are on'
  }
  /* The one failure anybody is likely to meet, and raw PostgREST JSON is a
     poor way to be told about it: the project is reachable and the key is
     right, the schema has simply not been applied yet. */
  if (said.includes('PGRST205')) {
    return 'the tables are not there yet — run supabase/schema.sql in the Supabase SQL editor'
  }
  return said
}

async function whoId(jwt: string | null) {
  if (!jwt) return null
  try {
    const res = await fetch(`${WALL_URL}/auth/v1/user`, {
      headers: { apikey: WALL_KEY, Authorization: `Bearer ${jwt}` },
    })
    if (!res.ok) return null
    return ((await res.json()) as { id: string }).id
  } catch { return null }
}

/* -------------------------------------------------------------- hooks */

export function useWall() {
  const [session, setSession] = useState<Session | null>(stored)
  /* Three states, not two. `undefined` is "not asked yet", `null` is
     "asked, and there is no profile" — which is a real condition: a
     moderator can remove somebody, and the account in auth.users survives
     that, so they can still sign in with nothing behind it. Collapsing the
     two left the page saying "fetching your profile" for ever. */
  const [me, setMe] = useState<Person | null | undefined>(undefined)
  const [notes, setNotes] = useState<Note[] | null>(null)
  const [folk, setFolk] = useState<Person[]>([])
  /** How I voted on each floot: +1, -1, or absent. */
  const [myVote, setMyVote] = useState<Map<number, 1 | -1>>(new Map())
  const [bonds, setBonds] = useState<Bond[]>([])
  const [dms, setDms] = useState<Dm[]>([])
  /* Fetched whole rather than per floot. The timeline is capped at 200 and
     a like is three short strings, so one request beats a request every
     time somebody opens a panel — and it means a count and the names
     behind it can never disagree. */
  const [voters, setVoters] = useState<Voter[]>([])
  /**
   * Moderator mode, as a view rather than a permission.
   *
   * Off, every rainbow control disappears and the page is the one
   * everybody else sees. It changes NOTHING in the database — `is_mod` is
   * untouched, every policy still says yes, and a hand-made request still
   * goes through. It is for looking at the room the way the room looks,
   * not for giving up the keys. Giving up the keys is `demote`, and
   * wall_anoint refuses to do it to yourself on purpose.
   *
   * Kept in localStorage so it survives a reload: a moderator who turned
   * it off to read the page would not want it back on every refresh.
   */
  const [modOn, setModOn] = useState(() => {
    try { return localStorage.getItem(MOD_OFF) !== '1' } catch { return true }
  })

  const flipMod = useCallback((on: boolean) => {
    setModOn(on)
    try {
      if (on) localStorage.removeItem(MOD_OFF)
      else localStorage.setItem(MOD_OFF, '1')
    } catch { /* it lasts the visit */ }
  }, [])
  const [comments, setComments] = useState<Comment[]>([])
  const [history, setHistory] = useState<Version[]>([])
  const [binned, setBinned] = useState<Binned[]>([])
  const [trouble, setTrouble] = useState<string | null>(null)
  const live = useRef(true)
  const token = useRef<Session | null>(session)
  token.current = session

  /* Set on the way IN as well as cleared on the way out, and that is the
     whole of a bug that cost an afternoon. A ref keeps its value across a
     remount — `useRef(true)` is an initial value, not a reset — so under
     StrictMode, which mounts, unmounts and mounts again in development,
     the cleanup from the first pass left this false for the life of the
     component. Every `if (!live.current) return` below then threw away its
     own result, and the wall sat on "Loading…" for ever while the network
     tab showed the requests completing. The same thing happens in
     production on any remount. */
  useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])

  /* One place that knows whether the token is still good, so no caller has
     to think about it. A refresh that fails means the session is over —
     signed out rather than left half-working. */
  const bearer = useCallback(async () => {
    const s = token.current
    if (!s) return null
    if (s.expires_at > Date.now()) return s.access_token
    try {
      const fresh = asSession(await auth('token?grant_type=refresh_token', {
        refresh_token: s.refresh_token,
      }) as never)
      keep(fresh)
      token.current = fresh
      if (live.current) setSession(fresh)
      return fresh.access_token
    } catch {
      keep(null)
      token.current = null
      if (live.current) { setSession(null); setMe(null) }
      return null
    }
  }, [])

  const rest = useCallback(async (path: string, init: RequestInit = {}) => {
    const jwt = await bearer()
    const res = await fetch(`${WALL_URL}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: WALL_KEY,
        Authorization: `Bearer ${jwt ?? WALL_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
        ...init.headers,
      },
    })
    if (!res.ok) {
      const said = await res.text()
      /* What a policy refusal looks like from out here. Worth naming,
         because "permission denied" is the expected answer to half the
         buttons a non-moderator could hand-craft. */
      if (res.status === 401 || res.status === 403) throw new Error('not allowed')
      throw new Error(said.slice(0, 200) || `${res.status}`)
    }
    return res
  }, [bearer])

  const refresh = useCallback(async () => {
    /* Nothing is readable signed out, by policy — so asking would be two
       requests that can only come back empty, and an error banner for a
       state that is not an error. */
    const jwt = await bearer()
    if (!jwt) {
      if (!live.current) return
      setNotes([]); setFolk([]); setBonds([]); setDms([])
      setMyVote(new Map()); setVoters([]); setComments([]); setHistory([])
      setBinned([])
      setTrouble(null)
      return
    }
    try {
      const head = { apikey: WALL_KEY, Authorization: `Bearer ${jwt}` }
      const [f, p] = await Promise.all([
        fetch(`${WALL_URL}/rest/v1/wall_feed?select=*&limit=200`, { headers: head }),
        fetch(`${WALL_URL}/rest/v1/wall_folk?select=*&order=joined`, { headers: head }),
      ])
      if (!f.ok) throw new Error(await f.text())
      if (!p.ok) throw new Error(await p.text())
      const feed = (await f.json()) as Note[]
      const people = (await p.json()) as Person[]
      if (!live.current) return
      setNotes(feed)
      setFolk(people)
      setTrouble(null)

      /* Which of them are mine, fetched separately rather than joined into
         the feed: "how many likes" is everybody's business and belongs in
         the view, "did I like it" is one row per viewer and would make the
         view depend on who is asking. */
      const id = await whoId(jwt)

      /* WHAT A SWALLOWED 404 COSTS, since this one cost a day. These six
         used to be `r.ok ? r.json() : []` — any failure became an empty
         list, which is indistinguishable from "nothing to show". So when
         `wall_history` did not exist at all, because that half of the
         schema had never been run, the page reported no error, showed no
         banner, and simply had no edit history in it. It looked finished.
         The only trace was a 404 in the console.
         
         The two codes worth naming are the two that mean the same thing:
         the file in supabase/ is ahead of the database. PGRST205 is a
         missing table or view, 42703 a missing column. Everything else is
         still shrugged off, because a member's dms coming back empty
         really is nothing to show. */
      const absent: string[] = []
      const grab = (path: string) => fetch(`${WALL_URL}/rest/v1/${path}`, { headers: head })
        .then(async (r) => {
          if (r.ok) return r.json()
          const said = await r.text().catch(() => '')
          if (said.includes('PGRST205') || said.includes('42703')) {
            absent.push(path.split('?')[0])
          }
          return []
        })
        .catch(() => [])

      /* Bonds and dms are filtered by their own policies to the rows this
         person is part of, so there is nothing to filter for here. */
      const [mine, b, d, vt, cm, hs, bn] = await Promise.all([
        id ? grab(`wall_votes?select=note_id,vote&voter=eq.${id}`) : Promise.resolve([]),
        grab('wall_bonds?select=*'),
        grab('wall_dms?select=*&order=sent'),
        grab('wall_voters?select=*'),
        grab('wall_comments?select=*'),
        grab('wall_history?select=*'),
        /* Everybody asks for the bin and only a moderator is given
           anything, which is `notes_read` doing the deciding rather than
           a `wall.mod` check here. Asking unconditionally also means the
           request is identical for every account, so the bin is not
           something you can infer the existence of from the network tab. */
        grab('wall_binned?select=*'),
      ])
      if (!live.current) return
      setMyVote(new Map((mine as { note_id: number; vote: 1 | -1 }[])
        .map((v) => [v.note_id, v.vote])))
      setBonds(b as Bond[])
      setDms(d as Dm[])
      setVoters(vt as Voter[])
      setComments(cm as Comment[])
      setHistory(hs as Version[])
      setBinned(bn as Binned[])
      if (absent.length > 0) {
        setTrouble(
          `${absent.join(', ')} ${absent.length === 1 ? 'is' : 'are'} not there `
          + '— run supabase/schema.sql in the Supabase SQL editor',
        )
      }
    } catch (e) {
      if (!live.current) return
      setNotes([])
      setTrouble(why(e))
    }
  }, [bearer])

  /* Who the token says I am. Read from the same list everyone else is
     read from, so the moderator flag the interface draws from is the one
     the database holds. */
  const whoAmI = useCallback(async (blank = true) => {
    const jwt = await bearer()
    if (!jwt) { setMe(null); return }
    /* `blank` is false when somebody is asking again rather than arriving.
       Dropping `me` to undefined is right on the way in — it is what puts
       "signing in…" on the screen instead of a wrong answer — and wrong
       on a recheck: `waiting` goes false for the length of the request,
       the waiting room unmounts, and it comes back with its own state
       gone. Which is how `check again` came to look like a dead button:
       it did ask, it did get an answer, and the component that was going
       to say so no longer existed. */
    if (blank) setMe(undefined)
    try {
      const res = await fetch(`${WALL_URL}/auth/v1/user`, {
        headers: { apikey: WALL_KEY, Authorization: `Bearer ${jwt}` },
      })
      if (!res.ok) throw new Error('no user')
      const { id } = (await res.json()) as { id: string }
      /* `*`, not a list of columns, and that is a fix rather than
         laziness: naming `approved` here made the whole request a 400
         against a database where the column did not exist yet, which
         PostgREST answers for the row it cannot shape — so the page said
         "there is no profile behind this account" to its own owner. The
         row is only ever my own, and wall_people holds no secret: the
         email and the password are in auth.users, which this key cannot
         reach at all. */
      const row = await fetch(
        `${WALL_URL}/rest/v1/wall_people?select=*&id=eq.${id}`,
        { headers: { apikey: WALL_KEY, Authorization: `Bearer ${jwt}` } },
      )
      /* CHECKED, because an error body is an object and `object[0]` is
         undefined — so a 4xx read exactly like an empty list, which is to
         say like somebody whose profile had been deleted. */
      if (!row.ok) throw new Error(await row.text())
      const rows = (await row.json()) as Person[]
      if (!live.current) return
      /* Genuinely absent: a moderator removed them, and the account in
         auth.users survives that. This is the only path that may say so. */
      setMe(rows[0] ?? null)
    } catch (e) {
      if (!live.current) return
      /* NOT null. `null` is an answer — "there is no profile behind this
         account" — and we did not get an answer, we failed to ask. Saying
         the one when you mean the other is how a friend with a content
         blocker was told his account had been deleted, on a page that
         also said the wall was not answering: two messages, both from a
         catch, both describing a network that never carried the question.
         `undefined` is the honest state, and the banner says the rest. */
      setMe(undefined)
      setTrouble(why(e))
    }
  }, [bearer])

  useEffect(() => { void refresh(); void whoAmI() }, [refresh, whoAmI, session?.access_token])

  /**
   * Get the picture out of the token, once, for accounts made before the
   * fix in `join`.
   *
   * Their metadata still carries the avatar, so Supabase keeps minting
   * tokens with it; clearing the metadata and taking a fresh token is the
   * only way to shrink what every request carries. Nothing reads this
   * metadata after signup — the trigger ran long ago and the row holds
   * the real bio and picture — so emptying it costs nothing.
   *
   * It cannot save the account that prompted all this: the repair itself
   * needs a request, and that request carries the header that is too big
   * to send. Past a certain size an account can only be fixed from the
   * Supabase dashboard. This is for everybody between "works" and "gone".
   */
  const deflated = useRef(false)
  useEffect(() => {
    const s = token.current
    if (deflated.current || !s) return

    let fat = ''
    try {
      const claims = JSON.parse(atob(
        s.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'),
      )) as { user_metadata?: { avatar?: string } }
      fat = claims.user_metadata?.avatar ?? ''
    } catch { return }
    if (!fat) return

    deflated.current = true
    void (async () => {
      try {
        await fetch(`${WALL_URL}/auth/v1/user`, {
          method: 'PUT',
          headers: {
            apikey: WALL_KEY,
            Authorization: `Bearer ${s.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ data: { avatar: null, bio: null } }),
        })
        /* The change only reaches NEWLY minted tokens, so the one in hand
           is still the big one until it is exchanged. */
        const fresh = asSession(await auth('token?grant_type=refresh_token', {
          refresh_token: s.refresh_token,
        }) as never)
        keep(fresh)
        token.current = fresh
        if (live.current) setSession(fresh)
      } catch { /* it stays as it was, and still works */ }
    })()
  }, [session?.access_token])

  /* Its own function rather than passing `whoAmI` out, because a click
     handler hands its event to whatever it calls and `whoAmI(event)` is a
     truthy first argument — the blink would have come back in by the back
     door. */
  const quietly = useCallback(async () => {
    await Promise.all([whoAmI(false), refresh()])
  }, [whoAmI, refresh])

  /* --------------------------------------------------------- the door */

  const join = useCallback(async (
    email: string, password: string, username: string,
    display: string, bio: string, avatar: string,
  ) => {
    /**
     * NAMES ONLY. The picture and the bio used to be here too, and that
     * one line cost an account.
     *
     * Whatever goes in `data` is stored as the user's metadata, and
     * Supabase puts the whole of that metadata inside every access token
     * it ever mints for the account — `user_metadata` is a claim in the
     * JWT. So a 99KB picture became a 133KB `Authorization` header on
     * every single request, which no proxy will carry: each one died
     * before it left the browser as `TypeError: Failed to fetch`, for the
     * life of the account, on every device. Measured on a real signup.
     *
     * The names stay because the trigger genuinely needs them inside the
     * signup transaction: a username collision has to abort the signup
     * itself, or it leaves an account with no profile behind it. They are
     * two short strings. Nothing else belongs in a token.
     */
    const json = await auth('signup', {
      email,
      password,
      /* Sent as typed. The database keeps the capitals; the unique index
         and the sign-in lookup are the things that ignore them. */
      data: { username: username.trim(), display: display || username },
    }) as { access_token?: string; refresh_token?: string; expires_in?: number }

    /* With "Confirm email" on in the Supabase dashboard, signup returns a
       user and no token: the account exists but is not usable until the
       link is clicked. Saying so is the whole of the handling — the
       alternative is a page that looks signed out for no stated reason. */
    if (!json.access_token) throw new Error('check your email')

    const s = asSession(json as never)
    keep(s)

    /* The rest of the profile goes to the ROW, in a second request, with
       the token we were just handed. A pending account may write its own
       row — see people_change — so this works before anybody is let in.
       
       Deliberately not fatal: if it fails, somebody has an account with
       no picture and a profile screen to fix it on, which is a far better
       failure than no account at all. */
    if (bio || avatar) {
      try {
        await fetch(`${WALL_URL}/rest/v1/wall_people?id=eq.${await whoId(json.access_token)}`, {
          method: 'PATCH',
          headers: {
            apikey: WALL_KEY,
            Authorization: `Bearer ${json.access_token}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          },
          body: JSON.stringify({ bio, avatar }),
        })
      } catch { /* they can set it on their profile */ }
    }

    setSession(s)
  }, [])

  /**
   * Sign in with an email, a username or a display name.
   *
   * Supabase only knows emails, so anything without an @ in it is turned
   * into one first by asking the database (wall_email_for). A handle that
   * resolves to nothing is reported as a wrong password rather than as "no
   * such person": the page should not be a tool for finding out who has an
   * account here.
   */
  const enter = useCallback(async (handle: string, password: string) => {
    let email = handle.trim()
    if (!email.includes('@')) {
      const res = await fetch(`${WALL_URL}/rest/v1/rpc/wall_email_for`, {
        method: 'POST',
        headers: { apikey: WALL_KEY, Authorization: `Bearer ${WALL_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle: email }),
      })
      const found = res.ok ? ((await res.json()) as string | null) : null
      if (!found) throw new Error('Invalid login credentials')
      email = found
    }
    const s = asSession(await auth('token?grant_type=password', { email, password }) as never)
    keep(s)
    setSession(s)
  }, [])

  const leave = useCallback(() => {
    keep(null)
    token.current = null
    setSession(null)
    setMe(null)
    void refresh()
  }, [refresh])

  /* ------------------------------------------------------------ doing */

  const edit = useCallback(async (display: string, bio: string, avatar: string) => {
    if (!me) return
    await rest(`wall_people?id=eq.${me.id}`, {
      method: 'PATCH', body: JSON.stringify({ display, bio, avatar }),
    })
    await Promise.all([refresh(), whoAmI()])
  }, [me, rest, refresh, whoAmI])

  /** A floot, or a comment on one when `on` is given. */
  const say = useCallback(async (body: string, on?: number) => {
    if (!me) return
    await rest('wall_notes', {
      method: 'POST',
      body: JSON.stringify({ author: me.id, body, ...(on ? { reply_to: on } : {}) }),
    })
    await refresh()
  }, [me, rest, refresh])

  /**
   * Delete, which no longer deletes.
   *
   * `wall_bin` stamps the floot instead of removing the row, and every
   * reading view skips a stamped one — so to the room this looks exactly
   * as it did before, and to a moderator it is a list that can be undone.
   * The author sees it go and that is the whole of their part in it; the
   * function refuses to restore for anybody but a moderator, so the bin
   * cannot be used as a draft folder.
   *
   * Still called `unsay` at the page's edge because that is what the
   * button means. What happens behind it is the database's business.
   */
  const unsay = useCallback(async (id: number) => {
    await rest('rpc/wall_bin', { method: 'POST', body: JSON.stringify({ note: id }) })
    await refresh()
  }, [rest, refresh])

  /** Back onto the timeline, with its karma and its comments intact. */
  const restore = useCallback(async (id: number) => {
    await rest('rpc/wall_unbin', { method: 'POST', body: JSON.stringify({ note: id }) })
    await refresh()
  }, [rest, refresh])

  /**
   * Gone for good, which is now a separate and moderator-only act.
   *
   * The bin exists so that deleting is not final, and this is the door out
   * of it for the cases where final is the point — a phone number, a real
   * name, something about somebody who never agreed to be on this page.
   * A plain DELETE, which `notes_remove` allows to a moderator and nobody
   * else, and which takes the floot's votes and replies with it.
   */
  const destroy = useCallback(async (id: number) => {
    await rest(`wall_notes?id=eq.${id}`, { method: 'DELETE' })
    await refresh()
  }, [rest, refresh])

  /**
   * Up, down, or neither.
   *
   * Pressing the arrow you already pressed takes the vote back, which is
   * the behaviour every site with arrows has — so `want` is compared with
   * what is already there and a repeat becomes a delete. Changing your
   * mind is an upsert on the same row rather than a delete and an insert,
   * so the count never dips through zero on the way past.
   */
  const vote = useCallback(async (id: number, want: 1 | -1) => {
    if (!me) return
    const had = myVote.get(id)
    if (had === want) {
      await rest(`wall_votes?note_id=eq.${id}&voter=eq.${me.id}`, { method: 'DELETE' })
    } else {
      await rest('wall_votes', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ note_id: id, voter: me.id, vote: want }),
      })
    }
    await refresh()
  }, [me, myVote, rest, refresh])

  /* A refloot is a floot with no words that points at another. Adding a
     comment to it is the quote-refloot: same row, with a body. */
  const refloot = useCallback(async (id: number, body = '') => {
    if (!me) return
    await rest('wall_notes', {
      method: 'POST',
      body: JSON.stringify({ author: me.id, body, refloot_of: id }),
    })
    await refresh()
  }, [me, rest, refresh])

  /* ------------------------------------------------------- the network */

  const ask = useCallback(async (id: string) => {
    if (!me) return
    await rest('wall_bonds', { method: 'POST', body: JSON.stringify({ asker: me.id, asked: id }) })
    await refresh()
  }, [me, rest, refresh])

  /* Only the asked person can do this; the policy enforces it, so a
     mistaken call from the wrong side fails rather than quietly
     befriending somebody who never answered. */
  const accept = useCallback(async (askerId: string) => {
    if (!me) return
    await rest(`wall_bonds?asker=eq.${askerId}&asked=eq.${me.id}`, {
      method: 'PATCH', body: JSON.stringify({ yes: true }),
    })
    await refresh()
  }, [me, rest, refresh])

  /* Withdrawing, declining and unfriending are one delete from different
     sides, so one function serves all three. */
  const unbond = useCallback(async (otherId: string) => {
    if (!me) return
    await rest(`wall_bonds?or=(and(asker.eq.${me.id},asked.eq.${otherId}),and(asker.eq.${otherId},asked.eq.${me.id}))`,
      { method: 'DELETE' })
    await refresh()
  }, [me, rest, refresh])

  /* Not `modDm` any more, and the rename is the point rather than tidying:
     the policy behind it says `wall_mod() or auth.uid() = sender`, so a
     name beginning with `mod` was telling every reader of this file — and
     the one who wrote the button — that a rank was required. It is in the
     moderator block below only because that is where it was born. */
  const rewriteDm = useCallback(async (id: number, body: string) => {
    await rest(`wall_dms?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ body }) })
    await refresh()
  }, [rest, refresh])

  const dropDm = useCallback(async (id: number) => {
    await rest(`wall_dms?id=eq.${id}`, { method: 'DELETE' })
    await refresh()
  }, [rest, refresh])

  /** `from` is for a moderator writing as somebody else; it defaults to me. */
  const sendDm = useCallback(async (toId: string, body: string, from?: string) => {
    if (!me) return
    await rest('wall_dms', {
      method: 'POST',
      body: JSON.stringify({ sender: from ?? me.id, getter: toId, body }),
    })
    await refresh()
  }, [me, rest, refresh])

  /* -------------------------------------------------------- moderator
     These are the same table writes as above with a wider reach, and what
     permits them is the policy in the schema, not this code. The interface
     draws the buttons from `me.is_mod`; the database decides whether they
     work. Flipping that flag in devtools gets you buttons that 403. */

  /* `edited_by` is sent for the sake of an immediate redraw, but the
     database stamps it regardless on any change of body — so the label
     cannot be left off by a request made outside this page. */
  /* The thumb on the scale. A separate column from the votes, so the names
     behind the number stay the names of people who actually pressed an
     arrow — see supabase/schema.sql. */
  const modKarma = useCallback(async (id: number, fudge: number) => {
    await rest(`wall_notes?id=eq.${id}`, {
      method: 'PATCH', body: JSON.stringify({ karma_fudge: fudge }),
    })
    await refresh()
  }, [rest, refresh])

  /* A friendship between two other people, made outright. The insert
     policy lets a moderator set `yes` on the way in, which an ordinary
     member cannot — they can only ask. */
  const modMakeBond = useCallback(async (a: string, b: string) => {
    await rest('wall_bonds', {
      method: 'POST', body: JSON.stringify({ asker: a, asked: b, yes: true }),
    })
    await refresh()
  }, [rest, refresh])

  const modBond = useCallback(async (asker: string, asked: string, yes: boolean) => {
    await rest(`wall_bonds?asker=eq.${asker}&asked=eq.${asked}`, {
      method: 'PATCH', body: JSON.stringify({ yes }),
    })
    await refresh()
  }, [rest, refresh])

  const modUnbond = useCallback(async (asker: string, asked: string) => {
    await rest(`wall_bonds?asker=eq.${asker}&asked=eq.${asked}`, { method: 'DELETE' })
    await refresh()
  }, [rest, refresh])

  /* Likewise. A floot or a comment, rewritten by its author or by a
     moderator; the database tells them apart and stamps whichever it was. */
  const rewrite = useCallback(async (id: number, body: string) => {
    if (!me) return
    await rest(`wall_notes?id=eq.${id}`, {
      method: 'PATCH', body: JSON.stringify({ body, edited_by: me.id }),
    })
    await refresh()
  }, [me, rest, refresh])

  const modProfile = useCallback(async (id: string, display: string, bio: string, avatar: string) => {
    await rest(`wall_people?id=eq.${id}`, {
      method: 'PATCH', body: JSON.stringify({ display, bio, avatar }),
    })
    await refresh()
  }, [rest, refresh])

  /* The account in auth.users stays; its profile and notes go, by the
     cascade. Deleting the account itself needs the service_role key, which
     has no business being in a web page. */
  const modDropPerson = useCallback(async (id: string) => {
    await rest(`wall_people?id=eq.${id}`, { method: 'DELETE' })
    await refresh()
  }, [rest, refresh])

  /* Through the function, because `is_mod` is not writable over REST by
     anybody — see supabase/schema.sql. The column grant is what stops an
     ordinary account promoting itself with one PATCH, which it could, and
     did, when this was a direct write. */
  /* Letting somebody in, or putting them back out.
     Through a function for the same reason as the flag above: `approved`
     is not writable over REST by anybody, so a pending account cannot
     approve the one row it is allowed to touch — its own. */
  const modLetIn = useCallback(async (id: string, on: boolean) => {
    await rest('rpc/wall_let_in', {
      method: 'POST', body: JSON.stringify({ target: id, on_off: on }),
    })
    await Promise.all([refresh(), whoAmI()])
  }, [rest, refresh, whoAmI])

  const modAnoint = useCallback(async (id: string, on: boolean) => {
    await rest('rpc/wall_anoint', {
      method: 'POST', body: JSON.stringify({ target: id, on_off: on }),
    })
    await refresh()
  }, [rest, refresh])

  return {
    me, notes, myVote, voters, comments, history, bonds, dms, trouble, refresh,
    binned,
    /**
     * The room, which is the people who are IN it.
     *
     * Filtered here rather than at the six places that draw a list, and
     * that is the point: the graph, the two dm columns, the friends desk
     * and the lookups behind them all read this, so somebody waiting at
     * the door cannot turn up as a node, a recipient or a name on a
     * message. A moderator sees the waiting rows through `queue` instead,
     * on the one screen that can do anything about them.
     */
    folk: folk.filter((p) => p.approved !== false),
    /** Who is waiting. Empty for everybody except a moderator, by policy. */
    queue: folk.filter((p) => p.approved === false),
    signedIn: session !== null,
    join, enter, leave, edit, say, unsay, restore, destroy, vote, refloot,
    ask, accept, unbond, sendDm, rewriteDm, dropDm,
    /** What the interface draws from: the power, and the choice to use it. */
    mod: me?.is_mod === true && modOn,
    /** The power itself, for the switch that turns the view off. */
    isMod: me?.is_mod === true,
    modOn, flipMod,
    /** Ask again whether I have been let in, without blinking. */
    recheck: quietly,
    rewrite, modProfile, modDropPerson, modAnoint, modKarma, modLetIn,
    modBond, modUnbond, modMakeBond,
    /**
     * Signed in, with a profile, and let in. Everything is behind this.
     *
     * `!== false` rather than `=== true`, and the difference is the hour
     * between pushing this code and running the schema: until the column
     * exists every row comes back without it, and asking for `true` would
     * have put the entire wall — its owner included — behind a door with
     * nobody on the other side to open it. Absent means "no such gate",
     * which is what a database without the column is saying.
     *
     * It costs nothing in the end. The gate is the policies, not this
     * line: a pending token gets an empty room whatever the page believes.
     */
    inside: me != null && me.approved !== false,
    /** Signed in, with a profile, and still waiting on Ivan. */
    waiting: me != null && me.approved === false,
  }
}

/**
 * A picture, shrunk until it is small enough to live in a text column.
 *
 * Avatars are data URLs in the profile row rather than files in object
 * storage, which is the right trade at this size: one fewer moving part,
 * no bucket to configure and no second set of policies to get wrong. It
 * would be the wrong trade at photo size, hence the ceiling.
 *
 * THE CEILING IS NOW ENFORCED, and it was not. The old version asked for
 * webp at quality 0.78 and trusted the answer. A browser that cannot
 * ENCODE webp — it will happily display it, which is why this looked
 * safe — does not fail that call: `toDataURL` quietly falls back to PNG,
 * and the quality argument is ignored for PNG because PNG is lossless. A
 * 192px square that should have been 5KB came back at 99KB, and the
 * ceiling this comment claimed existed was a number in a comment.
 *
 * What that cost is in `join` below. Measured on a real account: 99,062
 * characters.
 */
/**
 * The square somebody chose, in the pixels of the file they chose it from.
 *
 * Source pixels rather than anything on screen, because the thing on
 * screen is a scaled `<img>` whose size depends on the window — and a crop
 * expressed in those would mean something different at a different width.
 * The cropper does its arithmetic once, here is the answer.
 */
export type Crop = { x: number; y: number; side: number }

export async function shrink(file: File, crop?: Crop, side = 192): Promise<string> {
  const bitmap = await createImageBitmap(file)
  try {
    /* Down a step at a time if the quality ladder cannot get under the
       budget. Two steps is enough from 192px; the guard is a guard, not a
       loop anybody is expected to reach the end of. */
    for (const edge of [side, Math.round(side / 1.5), Math.round(side / 2)]) {
      const url = squeeze(paint(bitmap, edge, crop))
      if (url) return url
    }
    throw new Error('that picture will not shrink small enough — try a smaller one')
  } finally {
    bitmap.close()
  }
}

/** How big is the picture, for a cropper that has to know before it draws. */
export async function measure(file: File): Promise<{ w: number; h: number }> {
  const bitmap = await createImageBitmap(file)
  try {
    return { w: bitmap.width, h: bitmap.height }
  } finally {
    bitmap.close()
  }
}

/**
 * The square itself.
 *
 * With a crop, that exact region of the source — which is the point of
 * having one, and why the nine-argument `drawImage` is here. Without one,
 * cover from the centre, which is what every picture got before there was
 * a way to say otherwise and is still what a picture gets if somebody
 * drops one and saves without touching the handles.
 */
function paint(bitmap: ImageBitmap, side: number, crop?: Crop) {
  const canvas = document.createElement('canvas')
  canvas.width = side
  canvas.height = side
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no canvas')

  if (crop) {
    /* Clamped here as well as in the cropper. The arithmetic on screen is
       done in floats against a layout that can change under it, and
       `drawImage` given a region hanging over the edge paints transparent
       pixels into the overhang — a sliver of nothing down one side of a
       face. One line, and the worst case becomes a crop a pixel off. */
    const edge = Math.max(1, Math.min(crop.side, bitmap.width, bitmap.height))
    const x = Math.max(0, Math.min(crop.x, bitmap.width - edge))
    const y = Math.max(0, Math.min(crop.y, bitmap.height - edge))
    ctx.drawImage(bitmap, x, y, edge, edge, 0, 0, side, side)
    return canvas
  }

  const scale = Math.max(side / bitmap.width, side / bitmap.height)
  const w = bitmap.width * scale
  const h = bitmap.height * scale
  ctx.drawImage(bitmap, (side - w) / 2, (side - h) / 2, w, h)
  return canvas
}

/**
 * The smallest acceptable encoding of a square, or null if there is none.
 *
 * The budget is in CHARACTERS of data URL rather than bytes of image,
 * because characters are the thing that travels: this string goes in a
 * row, and until the fix in `join` it also went in every request header
 * for the life of the account.
 *
 * JPEG, never PNG, when webp cannot be encoded. PNG is lossless, so the
 * quality argument does nothing and the ladder below would try the same
 * oversized string four times.
 */
function squeeze(canvas: HTMLCanvasElement): string | null {
  const BUDGET = 24_000

  /* Ask the browser rather than assume. A 1px canvas is enough to find
     out whether an encoder exists: if it does not, the answer comes back
     as some other type, which is exactly the silent fallback that caused
     this. */
  const probe = document.createElement('canvas')
  const kind = probe.toDataURL('image/webp').startsWith('data:image/webp')
    ? 'image/webp'
    : 'image/jpeg'

  for (const quality of [0.78, 0.6, 0.45, 0.32]) {
    const url = canvas.toDataURL(kind, quality)
    /* Checked, because `kind` can still be refused — a browser with no
       webp AND no jpeg encoder would land back on PNG. Then nothing here
       is small enough and the caller tries a smaller square. */
    if (!url.startsWith(`data:${kind}`)) return null
    if (url.length <= BUDGET) return url
  }
  return null
}
