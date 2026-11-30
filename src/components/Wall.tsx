import { useState } from 'react'
import { shrink, useWall, type Note, type Person } from '../lib/wall'

/**
 * The comment wall, under the shelf.
 *
 * Sign up with an email, a name and a password, say something, and give
 * yourself a face and a line. It is a page of in-jokes and it looks like
 * one — but the accounts behind it are real accounts (see lib/wall and
 * supabase/schema.sql): the password is bcrypt'd by the server and never
 * passes through anything here, the email is the unique identity, and
 * every button below is permitted or refused by a database policy rather
 * than by this file remembering to ask.
 */

type Wall = ReturnType<typeof useWall>

/* What the auth endpoint says, said in English. Everything else is passed
   through: a message nobody anticipated is more use than "failed". */
function plainly(e: unknown) {
  const why = e instanceof Error ? e.message : 'something went wrong'
  if (/already registered/i.test(why)) return 'That email already has an account.'
  if (/duplicate key|wall_people_username_key/i.test(why)) return 'That name is taken.'
  if (/invalid login/i.test(why)) return 'Wrong email or password.'
  /* Only reachable while "Confirm email" is on in the Supabase dashboard.
     The raw message is accurate and tells you nothing to do about it. */
  if (/not confirmed/i.test(why)) return 'Check your email and click the link first.'
  if (/rate limit|too many/i.test(why)) return 'Too many tries. Give it a minute.'
  if (why === 'check your email') return 'Account made. Click the link in your email, then sign in.'
  if (why === 'not allowed') return 'The database said no.'
  return why
}

function Face({
  person, size = 'sm',
}: { person: { username: string; avatar: string }; size?: 'sm' | 'lg' }) {
  if (person.avatar) return <img className={`face face-${size}`} src={person.avatar} alt="" />
  /* No picture: the first letter, which is at least theirs. */
  return (
    <span className={`face face-${size} is-blank`} aria-hidden="true">
      {person.username.slice(0, 1).toUpperCase()}
    </span>
  )
}

/* ------------------------------------------------------------ sign in */

function Door({ wall }: { wall: Wall }) {
  const [mode, setMode] = useState<'in' | 'new'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [username, setUsername] = useState('')
  const [bio, setBio] = useState('')
  const [avatar, setAvatar] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)

  const go = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setSaid(null)
    try {
      if (mode === 'new') await wall.join(email, password, username, bio, avatar)
      else await wall.enter(email, password)
    } catch (err) {
      setSaid(plainly(err))
    } finally {
      setBusy(false)
    }
  }

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) setAvatar(await shrink(file))
  }

  return (
    <form className="door" onSubmit={go}>
      <div className="door-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'in'}
          className={mode === 'in' ? 'door-tab is-here' : 'door-tab'}
          onClick={() => { setMode('in'); setSaid(null) }}>Sign in</button>
        <button type="button" role="tab" aria-selected={mode === 'new'}
          className={mode === 'new' ? 'door-tab is-here' : 'door-tab'}
          onClick={() => { setMode('new'); setSaid(null) }}>New here</button>
      </div>

      <label className="field">
        <span>Email</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
          autoComplete="email" required />
      </label>

      <label className="field">
        <span>Password</span>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'new' ? 'new-password' : 'current-password'}
          minLength={6} required />
      </label>

      {mode === 'new' && (
        <>
          <label className="field">
            <span>Name on the wall</span>
            <input value={username} onChange={(e) => setUsername(e.target.value)}
              autoComplete="off" autoCapitalize="off" spellCheck={false}
              minLength={2} maxLength={24} required />
          </label>
          <label className="field">
            <span>A line about you</span>
            <input value={bio} onChange={(e) => setBio(e.target.value)} maxLength={140} />
          </label>
          <label className="field">
            <span>A face</span>
            <span className="field-file">
              <input type="file" accept="image/*" onChange={pick} />
              {avatar && <Face person={{ username: username || '?', avatar }} />}
            </span>
          </label>
        </>
      )}

      <p className="door-go">
        <button type="submit" className="wall-lock" disabled={busy}>
          {busy ? 'One moment' : mode === 'new' ? 'Join' : 'Sign in'}
        </button>
        {said && <span className="door-said">{said}</span>}
      </p>
    </form>
  )
}

/* ---------------------------------------------------------------- me */

function Mine({ wall }: { wall: Wall }) {
  const me = wall.me
  const [open, setOpen] = useState(false)
  const [bio, setBio] = useState('')
  const [avatar, setAvatar] = useState('')
  const [busy, setBusy] = useState(false)

  if (me === undefined) return <p className="wall-quiet">Signed in. Fetching your profile…</p>

  /* Signed in with no profile behind it. A moderator removed them; the
     account itself survives, because deleting that needs a key no web page
     should hold. Saying so beats a spinner that never stops. */
  if (me === null) {
    return (
      <p className="wall-quiet">
        This account has no profile on the wall any more.{' '}
        <button type="button" className="said-act" onClick={wall.leave}>Sign out</button>
      </p>
    )
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try { await wall.edit(bio, avatar); setOpen(false) } finally { setBusy(false) }
  }

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) setAvatar(await shrink(file))
  }

  return (
    <div className="mine">
      <Face person={me} size="lg" />
      <div className="mine-who">
        <p className="mine-name">
          {me.username}
          {me.is_mod && <span className="mod-tag">mod</span>}
        </p>
        {me.bio && <p className="mine-bio">{me.bio}</p>}
      </div>
      <p className="mine-acts">
        <button type="button" className="wall-lock" onClick={() => {
          setBio(me.bio); setAvatar(me.avatar); setOpen((o) => !o)
        }}>{open ? 'Cancel' : 'Edit'}</button>
        <button type="button" className="wall-lock" onClick={wall.leave}>Sign out</button>
      </p>

      {open && (
        <form className="mine-edit" onSubmit={save}>
          <label className="field">
            <span>A line about you</span>
            <input value={bio} onChange={(e) => setBio(e.target.value)} maxLength={140} />
          </label>
          <label className="field">
            <span>A face</span>
            <span className="field-file">
              <input type="file" accept="image/*" onChange={pick} />
              {avatar && <img className="face" src={avatar} alt="" />}
            </span>
          </label>
          <p className="door-go">
            <button type="submit" className="wall-lock" disabled={busy}>
              {busy ? 'Saving' : 'Save'}
            </button>
          </p>
        </form>
      )}
    </div>
  )
}

/* ------------------------------------------------------------- a note */

function Said({ note, wall }: { note: Note; wall: Wall }) {
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState(note.body)
  const [said, setSaid] = useState<string | null>(null)
  const mine = wall.me?.id === note.author

  const when = new Date(note.posted).toLocaleDateString('en-NZ', {
    day: 'numeric', month: 'short', year: 'numeric',
  })

  const run = async (job: Promise<void>) => {
    setSaid(null)
    try { await job } catch (e) { setSaid(plainly(e)) }
  }

  return (
    <li className="said">
      <Face person={note} />
      <div className="said-body">
        <p className="said-head">
          <span className="said-name">{note.username}</span>
          {note.is_mod && <span className="mod-tag">mod</span>}
          <span className="said-when">{when}</span>
          {note.edited_by && <span className="said-edited">edited by {note.edited_by}</span>}
        </p>

        {editing ? (
          <form
            className="said-edit"
            onSubmit={async (e) => {
              e.preventDefault()
              await run(wall.modNote(note.id, body).then(() => setEditing(false)))
            }}
          >
            <textarea value={body} onChange={(e) => setBody(e.target.value)}
              rows={3} maxLength={1000} aria-label="Rewrite this note" />
            <p className="door-go">
              <button type="submit" className="wall-lock">Save</button>
              <button type="button" className="wall-lock"
                onClick={() => { setBody(note.body); setEditing(false) }}>Cancel</button>
            </p>
          </form>
        ) : (
          <p className="said-text">{note.body}</p>
        )}

        {(mine || wall.mod) && !editing && (
          <p className="said-acts">
            {wall.mod && (
              <button type="button" className="said-act" onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
            <button type="button" className="said-act is-drop"
              onClick={() => { void run(wall.unsay(note.id)) }}>
              Delete
            </button>
          </p>
        )}

        {said && <p className="door-said">{said}</p>}
      </div>
    </li>
  )
}

/* ---------------------------------------------------------- the desk */

function Desk({ wall }: { wall: Wall }) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Person | null>(null)
  const [bio, setBio] = useState('')
  const [avatar, setAvatar] = useState('')
  const [said, setSaid] = useState<string | null>(null)

  if (!wall.mod) return null

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) setAvatar(await shrink(file))
  }

  const run = async (job: Promise<void>) => {
    setSaid(null)
    try { await job } catch (e) { setSaid(plainly(e)) }
  }

  return (
    <div className="desk">
      <p className="desk-head">
        <button type="button" className="wall-lock" onClick={() => setOpen((o) => !o)}>
          {open ? 'Close the desk' : `Moderator desk · ${wall.folk.length} people`}
        </button>
        {said && <span className="door-said">{said}</span>}
      </p>

      {open && (
        <ul className="desk-list">
          {wall.folk.map((p) => (
            <li key={p.id} className="desk-row">
              <Face person={p} />
              <span className="desk-who">
                <span className="said-name">{p.username}</span>
                {p.is_mod && <span className="mod-tag">mod</span>}
                {p.bio && <span className="desk-bio">{p.bio}</span>}
              </span>
              <span className="desk-acts">
                <button type="button" className="said-act" onClick={() => {
                  setEditing(p); setBio(p.bio); setAvatar(p.avatar)
                }}>Edit</button>
                {p.id !== wall.me?.id && (
                  <>
                    <button type="button" className="said-act"
                      onClick={() => { void run(wall.modAnoint(p.id, !p.is_mod)) }}>
                      {p.is_mod ? 'Demote' : 'Promote'}
                    </button>
                    <button type="button" className="said-act is-drop"
                      onClick={() => { void run(wall.modDropPerson(p.id)) }}>
                      Remove
                    </button>
                  </>
                )}
              </span>

              {editing?.id === p.id && (
                <form
                  className="desk-edit"
                  onSubmit={async (e) => {
                    e.preventDefault()
                    await run(wall.modProfile(p.id, bio, avatar).then(() => setEditing(null)))
                  }}
                >
                  <label className="field">
                    <span>Their line</span>
                    <input value={bio} onChange={(e) => setBio(e.target.value)} maxLength={140} />
                  </label>
                  <label className="field">
                    <span>Their face</span>
                    <span className="field-file">
                      <input type="file" accept="image/*" onChange={pick} />
                      {avatar && <img className="face" src={avatar} alt="" />}
                    </span>
                  </label>
                  <p className="door-go">
                    <button type="submit" className="wall-lock">Save</button>
                    <button type="button" className="wall-lock"
                      onClick={() => setEditing(null)}>Cancel</button>
                  </p>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/* ---------------------------------------------------------------- all */

export default function Wall() {
  const wall = useWall()
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)

  const post = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!body.trim()) return
    setBusy(true)
    setSaid(null)
    try { await wall.say(body.trim()); setBody('') }
    catch (err) { setSaid(plainly(err)) }
    finally { setBusy(false) }
  }

  return (
    <section className="wall-talk">
      <h2 className="wall-talk-head">Say something</h2>

      {wall.signedIn ? <Mine wall={wall} /> : <Door wall={wall} />}
      <Desk wall={wall} />

      {wall.me && (
        <form className="sayer" onSubmit={post}>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            maxLength={1000}
            placeholder="Go on then"
            aria-label="Your comment"
          />
          <p className="door-go">
            <button type="submit" className="wall-lock" disabled={busy || !body.trim()}>
              {busy ? 'Posting' : 'Post'}
            </button>
            {said && <span className="door-said">{said}</span>}
          </p>
        </form>
      )}

      {wall.trouble && <p className="wall-trouble">The wall is not answering: {wall.trouble}</p>}

      {wall.notes === null ? (
        <p className="wall-quiet">Loading…</p>
      ) : wall.notes.length === 0 ? (
        <p className="wall-quiet">Nobody has said anything yet.</p>
      ) : (
        <ul className="saids">
          {wall.notes.map((n) => <Said key={n.id} note={n} wall={wall} />)}
        </ul>
      )}
    </section>
  )
}
