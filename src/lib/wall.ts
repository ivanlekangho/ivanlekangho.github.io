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

export type Person = {
  id: string
  username: string
  bio: string
  avatar: string
  is_mod: boolean
}

export type Note = {
  id: number
  author: string
  username: string
  body: string
  posted: string
  avatar: string
  bio: string
  is_mod: boolean
  /** The moderator who rewrote it, by name, where one did. */
  edited_by: string | null
}

type Session = { access_token: string; refresh_token: string; expires_at: number }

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
    try {
      const jwt = await bearer()
      const head = { apikey: WALL_KEY, Authorization: `Bearer ${jwt ?? WALL_KEY}` }
      const [f, p] = await Promise.all([
        fetch(`${WALL_URL}/rest/v1/wall_feed?select=*&limit=200`, { headers: head }),
        fetch(`${WALL_URL}/rest/v1/wall_people?select=id,username,bio,avatar,is_mod&order=joined`, { headers: head }),
      ])
      if (!f.ok) throw new Error(await f.text())
      if (!p.ok) throw new Error(await p.text())
      const feed = (await f.json()) as Note[]
      const people = (await p.json()) as Person[]
      if (!live.current) return
      setNotes(feed)
      setFolk(people)
      setTrouble(null)
    } catch (e) {
      if (!live.current) return
      const why = e instanceof Error ? e.message : 'could not reach the wall'
      setNotes([])
      /* The one failure anybody is likely to meet, and raw PostgREST JSON
         is a poor way to be told about it: the project is reachable and
         the key is right, the schema has simply not been applied yet. */
      setTrouble(
        why.includes('PGRST205')
          ? 'the tables are not there yet — run supabase/schema.sql in the Supabase SQL editor'
          : why,
      )
    }
  }, [bearer])

  /* Who the token says I am. Read from the same list everyone else is
     read from, so the moderator flag the interface draws from is the one
     the database holds. */
  const whoAmI = useCallback(async () => {
    const jwt = await bearer()
    if (!jwt) { setMe(null); return }
    setMe(undefined)
    try {
      const res = await fetch(`${WALL_URL}/auth/v1/user`, {
        headers: { apikey: WALL_KEY, Authorization: `Bearer ${jwt}` },
      })
      if (!res.ok) throw new Error('no user')
      const { id } = (await res.json()) as { id: string }
      const row = await fetch(
        `${WALL_URL}/rest/v1/wall_people?select=id,username,bio,avatar,is_mod&id=eq.${id}`,
        { headers: { apikey: WALL_KEY, Authorization: `Bearer ${jwt}` } },
      )
      const rows = (await row.json()) as Person[]
      if (live.current) setMe(rows[0] ?? null)
    } catch {
      if (live.current) setMe(null)
    }
  }, [bearer])

  useEffect(() => { void refresh(); void whoAmI() }, [refresh, whoAmI, session?.access_token])

  /* --------------------------------------------------------- the door */

  const join = useCallback(async (
    email: string, password: string, username: string, bio: string, avatar: string,
  ) => {
    const json = await auth('signup', {
      email,
      password,
      data: { username: username.toLowerCase(), bio, avatar },
    }) as { access_token?: string; refresh_token?: string; expires_in?: number }

    /* With "Confirm email" on in the Supabase dashboard, signup returns a
       user and no token: the account exists but is not usable until the
       link is clicked. Saying so is the whole of the handling — the
       alternative is a page that looks signed out for no stated reason. */
    if (!json.access_token) throw new Error('check your email')

    const s = asSession(json as never)
    keep(s)
    setSession(s)
  }, [])

  const enter = useCallback(async (email: string, password: string) => {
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

  const edit = useCallback(async (bio: string, avatar: string) => {
    if (!me) return
    await rest(`wall_people?id=eq.${me.id}`, {
      method: 'PATCH', body: JSON.stringify({ bio, avatar }),
    })
    await Promise.all([refresh(), whoAmI()])
  }, [me, rest, refresh, whoAmI])

  const say = useCallback(async (body: string) => {
    if (!me) return
    await rest('wall_notes', {
      method: 'POST', body: JSON.stringify({ author: me.id, body }),
    })
    await refresh()
  }, [me, rest, refresh])

  const unsay = useCallback(async (id: number) => {
    await rest(`wall_notes?id=eq.${id}`, { method: 'DELETE' })
    await refresh()
  }, [rest, refresh])

  /* -------------------------------------------------------- moderator
     These are the same table writes as above with a wider reach, and what
     permits them is the policy in the schema, not this code. The interface
     draws the buttons from `me.is_mod`; the database decides whether they
     work. Flipping that flag in devtools gets you buttons that 403. */

  /* `edited_by` is sent for the sake of an immediate redraw, but the
     database stamps it regardless on any change of body — so the label
     cannot be left off by a request made outside this page. */
  const modNote = useCallback(async (id: number, body: string) => {
    if (!me) return
    await rest(`wall_notes?id=eq.${id}`, {
      method: 'PATCH', body: JSON.stringify({ body, edited_by: me.id }),
    })
    await refresh()
  }, [me, rest, refresh])

  const modProfile = useCallback(async (id: string, bio: string, avatar: string) => {
    await rest(`wall_people?id=eq.${id}`, {
      method: 'PATCH', body: JSON.stringify({ bio, avatar }),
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
  const modAnoint = useCallback(async (id: string, on: boolean) => {
    await rest('rpc/wall_anoint', {
      method: 'POST', body: JSON.stringify({ target: id, on_off: on }),
    })
    await refresh()
  }, [rest, refresh])

  return {
    me, notes, folk, trouble, refresh,
    signedIn: session !== null,
    join, enter, leave, edit, say, unsay,
    mod: me?.is_mod === true,
    modNote, modProfile, modDropPerson, modAnoint,
  }
}

/**
 * A picture, shrunk until it is small enough to live in a text column.
 *
 * Avatars are data URLs in the profile row rather than files in object
 * storage, which is the right trade at this size: one fewer moving part,
 * no bucket to configure and no second set of policies to get wrong. A
 * 192px square is a few kilobytes. It would be the wrong trade at photo
 * size, hence the ceiling.
 */
export async function shrink(file: File, side = 192): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = side
  canvas.height = side
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no canvas')

  /* Cover, not contain: an avatar is a square hole and a face should fill
     it rather than sit in it with bars. */
  const scale = Math.max(side / bitmap.width, side / bitmap.height)
  const w = bitmap.width * scale
  const h = bitmap.height * scale
  ctx.drawImage(bitmap, (side - w) / 2, (side - h) / 2, w, h)
  bitmap.close()

  return canvas.toDataURL('image/webp', 0.78)
}
