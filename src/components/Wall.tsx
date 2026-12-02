import { Fragment, useEffect, useRef, useState } from 'react'
import Sheet from './Sheet'
import {
  measure, shrink, useWall,
  type Bond, type Comment, type Crop, type Note, type Person,
} from '../lib/wall'

/**
 * flutterer — the wall behind the portrait.
 *
 * Floots, refloots, likes and a moderator with a grand title. It is a
 * pastiche of a 2010s timeline and it is meant to be; the accounts behind
 * it are real ones all the same (see lib/wall and supabase/schema.sql).
 *
 * The page is lowercased in CSS rather than in the copy, which also
 * lowercases what people type. That is the look that was asked for, and it
 * is display only — the database keeps whatever case somebody wrote.
 */

type Wall = ReturnType<typeof useWall>

function plainly(e: unknown) {
  const raw = e instanceof Error ? e.message : 'something went wrong'
  /* PostgREST hands a raised exception back as a JSON object, and the only
     part of it anybody wants is one field. The functions in the schema
     raise plain English on purpose — `not a moderator`, `not yours to
     delete` — and without this the page printed the wrapper around it:
     `{"code":"P0001","details":null,"hint":null,"message":"not a
     moderator"}`, at a person who pressed a button. */
  const why = unwrap(raw)
  if (/already registered/i.test(why)) return 'that email already has an account'
  /* Ordered: the refloot index is a duplicate-key error too, and the
     catch-all below used to claim a name collision for it — which is how
     reflooting twice came to say "that name is taken". A broad pattern
     under a narrow one answers for things it knows nothing about. */
  if (/one_refloot/i.test(why)) return 'you already reflooted that'
  if (/display_fold|display_key/i.test(why)) return 'someone already goes by that'
  if (/username_fold|username_key/i.test(why)) return 'that name is taken'
  if (/avatar_small/i.test(why)) return 'that picture is too big — pick a smaller one'
  if (/duplicate key/i.test(why)) return 'that already exists'
  if (/invalid login/i.test(why)) return 'wrong name or password'
  if (/not confirmed/i.test(why)) return 'check your email and click the link first'
  if (/rate limit|too many/i.test(why)) return 'too many tries, give it a minute'
  if (why === 'check your email') return 'account made — click the link in your email, then sign in'
  if (why === 'not allowed') return 'the database said no'
  /* The gap between pushing this and pasting the schema, said plainly
     instead of as `Could not find the function public.wall_bin(note) in
     the schema cache`. Deliberately NOT a fallback to a plain DELETE: the
     whole point of the bin is that deleting stops being final, and a
     quiet hard delete whenever the function is missing would be the one
     behaviour this was built to remove. Better to refuse and say why. */
  if (/PGRST202/.test(raw) || /find the function/i.test(why)) {
    return 'the database is behind the page — run supabase/schema.sql'
  }
  return why
}

/** The message out of a PostgREST error body, or the body if it is not one. */
function unwrap(said: string) {
  if (!said.startsWith('{')) return said
  try {
    const body = JSON.parse(said) as { message?: unknown }
    return typeof body.message === 'string' && body.message !== '' ? body.message : said
  } catch {
    return said
  }
}

/**
 * The disclosure, and the history behind it.
 *
 * One place, so the floot, the comment and the message all say it the same
 * way. Pressing it shows every version the thing has had: who wrote it,
 * when, and what it said — starting with whoever posted it in the first
 * place and ending with what is on screen now.
 *
 * WHICH VERSION BELONGS TO WHOM IS THE WHOLE TRICK HERE, because the table
 * is shaped the other way round. `wall_edits` holds, per edit, the text as
 * it stood BEFORE that edit, together with the person who replaced it. So
 * a row does not describe a version somebody wrote — it describes a
 * version somebody ENDED. Printing the rows as they come out gives you
 * each old text under the name of the person who got rid of it, which is
 * the opposite of authorship, and that is what this used to do.
 *
 * Shifted by one, it comes right. The first version was written by the
 * author, when they posted. Every version after it was written by the
 * editor of the row before. The current body is the last version and was
 * written by the last editor — and it is not in the table at all, which is
 * why `now` has to be handed in. Hence the three props: `who` and `when`
 * attribute the original, the rows attribute everything after it, and
 * `now` supplies the text of the final link.
 *
 * Who can see this is the database's business, not a check here — a floot's
 * history is readable by every member because the floot is; a message's is
 * readable by its two people and a moderator because the message is. The
 * list is simply whatever came back.
 */
function Edited({ wall, kind, id, by, at, who, when, now }: {
  wall: Wall
  kind: 'note' | 'dm'
  id: number
  /** The last editor, for the disclosure line itself. */
  by: string | null
  at: string | null
  /** Who posted it, who therefore wrote the first version. */
  who: string
  /** When they posted it. */
  when: string
  /** What it says at this moment, which no row records. */
  now: string
}) {
  const [open, setOpen] = useState(false)
  if (!by) return null

  const was = wall.history.filter((h) => h.kind === kind && h.thing === id)

  /* The shift described above. Each row hands its author credit to the
     NEXT version along, and the original takes its name from the poster. */
  const chain = was.length === 0 ? [] : [
    { key: 'first', by: who, at: when, text: was[0].was, label: 'original' },
    ...was.map((h, i) => ({
      key: String(h.id),
      by: h.display ?? 'somebody',
      at: h.at,
      text: i + 1 < was.length ? was[i + 1].was : now,
      /* Only the two ends are named. The versions in between used to say
         `then`, which was a word doing no work — their place in the chain
         is already given by the order and by the name and date on the
         line, and three of them in a row read as a stutter. */
      label: i + 1 < was.length ? '' : 'now',
    })),
  ]

  return (
    <>
      <button type="button" className="floot-edited" aria-expanded={open}
        onClick={() => setOpen((o) => !o)}>
        edited by {by}{at && <> · {stamp(at)}</>}
      </button>

      {open && (chain.length === 0 ? (
        /* Honest about the hole rather than terse about it. Edits made
           before the wall started keeping old versions set `edited_by`
           and wrote no row, so for those the original really is gone —
           which is a different thing from "this was never edited", and
           the reader deserves to be told which one they are looking at. */
        <p className="was-none">
          this was changed before the wall started keeping old versions,
          so what it first said was not saved
        </p>
      ) : (
        <ol className="was">
          {chain.map((v) => (
            <li key={v.key} className={v.label === 'now' ? 'was-latest' : undefined}>
              <span className="was-when">
                {v.label && <span className="was-label">{v.label}</span>}
                {v.by} · {stamp(v.at)}
              </span>
              <span className="was-text">
                {v.text || <span className="was-empty">(nothing)</span>}
              </span>
            </li>
          ))}
        </ol>
      ))}
    </>
  )
}

/** To the minute, because "3 nov" is no use on a day everyone posted. */
function stamp(iso: string) {
  return new Date(iso).toLocaleString('en-NZ', {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  })
}

/**
 * Nobody's picture.
 *
 * The neutral silhouette every app uses, and for the reason they all use
 * it: a placeholder should say "no picture" and nothing else. The daft
 * face that was here first was funnier and was also a character the page
 * had invented and attached to somebody who never chose it.
 *
 * Inline SVG rather than a file, so it is crisp at the 1.5rem it appears
 * at in the graph and the 4.25rem it appears at on a profile, and there is
 * nothing to fetch.
 */
function Nobody() {
  return (
    <svg viewBox="0 0 40 40" className="nobody" aria-hidden="true">
      <rect width="40" height="40" fill="#C9CFD6" />
      <circle cx="20" cy="15.5" r="6.4" fill="#F2F4F6" />
      {/* Shoulders, clipped by the box rather than drawn closed, which is
          what makes it read as a figure continuing past the frame. */}
      <path d="M6.5 40c0-7.8 6-13 13.5-13s13.5 5.2 13.5 13Z" fill="#F2F4F6" />
    </svg>
  )
}

/** A bot's face, for the voters a moderator conjured. */
function Robot() {
  return (
    <svg viewBox="0 0 40 40" className="nobody" aria-hidden="true">
      <rect width="40" height="40" fill="#C9CFD6" />
      <g fill="#F2F4F6">
        <rect x="9.5" y="14" width="21" height="16" rx="4" />
        <rect x="19" y="7.5" width="2" height="5" rx="1" />
        <circle cx="20" cy="6.5" r="2.2" />
      </g>
      <g fill="#8D96A3">
        <circle cx="15.5" cy="21" r="2.4" />
        <circle cx="24.5" cy="21" r="2.4" />
        <rect x="15" y="25.5" width="10" height="1.8" rx="0.9" />
      </g>
    </svg>
  )
}

function Face({
  who, size = 'sm',
}: { who: { display: string; avatar: string; bot?: boolean }; size?: 'sm' | 'lg' }) {
  if (who.avatar) return <img className={`face face-${size}`} src={who.avatar} alt="" />
  return (
    <span className={`face face-${size} is-blank`} aria-hidden="true">
      {who.bot ? <Robot /> : <Nobody />}
    </span>
  )
}

/**
 * Somebody as they should be shown, with my own hidden mod mode applied.
 *
 * Only MINE. Another person's flag is a fact about them and my local
 * switch has no business editing it — turning my own mode off should make
 * the page look like everybody else's, not make everybody else look like
 * they are not moderators.
 *
 * `id` is passed separately because the shapes differ: a person row has
 * `id`, a floot has `author`, a comment has `author`. Rather than teach
 * this to recognise all three, the caller says which field is the person.
 */
function shown<T extends { is_mod?: boolean }>(wall: Wall, who: T, id?: string): T {
  if (id && id === wall.me?.id && wall.isMod && !wall.modOn) return { ...who, is_mod: false }
  return who
}

/** Display name over @username, which is the whole convention being aped. */
function Names({ who }: { who: { display: string; username: string; is_mod?: boolean } }) {
  return (
    <span className="names">
      <span className="names-display">
        {who.display}
        {who.is_mod && <span className="mod-tag">mod</span>}
      </span>
      <span className="names-at">@{who.username}</span>
    </span>
  )
}

/**
 * Choosing a picture: drop it, or click, and then say which bit of it.
 *
 * TWO THINGS WERE WRONG WITH THE FILE INPUT THIS REPLACES. Dropping a
 * photograph onto it did nothing, because a bare `<input type=file>` is not
 * a drop target — people try it, the browser helpfully navigates away to
 * the image instead, and they lose the form they were filling in. And every
 * picture was cropped dead centre, which is fine for a passport photo and
 * wrong for almost anything else: a face at the edge of a wide photo came
 * out as a shoulder.
 *
 * So this is a drop zone that is also a button, and once there is a file,
 * a square window over it that can be dragged and zoomed. Everything is
 * kept in SOURCE PIXELS rather than screen ones — `x`, `y` and `side` are
 * a region of the file, and the scale to show it at is derived from the
 * box each time it draws. The alternative, storing where the image sits on
 * screen, means a crop that changes meaning when the window is resized or
 * the phone is turned.
 *
 * The preview is a circle because the avatar is a circle everywhere else,
 * and a cropper that shows a square while the result is round is a cropper
 * that lies about the corners.
 */
function PicField({ value, onPick, onClear }: {
  value: string
  onPick: (data: string) => void
  onClear?: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null)
  const [url, setUrl] = useState<string>('')
  const [crop, setCrop] = useState<Crop>({ x: 0, y: 0, side: 1 })
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [oops, setOops] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)

  /* Revoked on the way out, and on the way to the next picture. An object
     URL is a reference the document holds onto until it is told not to,
     so choosing six photographs in a row otherwise leaves five decoded
     images in memory for the life of the page. */
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  const take = async (f: File | undefined | null) => {
    if (!f) return
    setOops(null)
    if (!f.type.startsWith('image/')) {
      setOops('that is not a picture')
      return
    }
    try {
      const size = await measure(f)
      const side = Math.min(size.w, size.h)
      if (url) URL.revokeObjectURL(url)
      setFile(f)
      setNat(size)
      setUrl(URL.createObjectURL(f))
      /* Opens on the centre square, which is exactly the crop every
         picture used to get. Somebody who drops a photograph and presses
         save without touching anything gets the old behaviour. */
      setCrop({ x: (size.w - side) / 2, y: (size.h - side) / 2, side })
    } catch {
      setOops('that picture could not be opened')
    }
  }

  const done = async () => {
    if (!file) return
    setBusy(true); setOops(null)
    try {
      onPick(await shrink(file, crop))
      if (url) URL.revokeObjectURL(url)
      setUrl(''); setFile(null); setNat(null)
    } catch (err) {
      setOops(plainly(err))
    } finally {
      setBusy(false)
    }
  }

  /* Dragging, in source pixels. The box is square and the crop is square,
     so one number converts between them — and reading the box's width on
     every move rather than once means the maths survives a resize. */
  const per = () => (nat ? crop.side / (box.current?.clientWidth || 1) : 1)

  const nudge = (dx: number, dy: number) => {
    if (!nat || !Number.isFinite(dx) || !Number.isFinite(dy)) return
    setCrop((c) => ({
      ...c,
      x: Math.max(0, Math.min(nat.w - c.side, c.x + dx)),
      y: Math.max(0, Math.min(nat.h - c.side, c.y + dy)),
    }))
  }

  /* WHERE THE POINTER WAS LAST, kept by hand, because `movementX` is not
     everywhere. It is missing from PointerEvent on Safari before 17 — and
     the browser that started all of this was one that could not encode
     webp, so "old Safari" is not a hypothetical reader of this page.
     Multiplying `undefined` gives NaN, NaN survives every clamp written
     with Math.min, and the crop would have become `NaN%` on the first
     drag: a picture that vanishes, with nothing in the console.
     
     Two clientX readings subtract to the same number everywhere. */
  const was = useRef<{ x: number; y: number } | null>(null)

  const grab = (e: React.PointerEvent) => {
    was.current = { x: e.clientX, y: e.clientY }
    /* Capture, so a drag that leaves the little box keeps working instead
       of stopping dead at the border. Guarded because a pointer that has
       already been released throws here, which would take the handler and
       the rest of the drag with it. */
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* fine */ }
  }

  const drag = (e: React.PointerEvent) => {
    if (!nat || e.buttons === 0 || !was.current) return
    const k = per()
    const dx = e.clientX - was.current.x
    const dy = e.clientY - was.current.y
    was.current = { x: e.clientX, y: e.clientY }
    nudge(-dx * k, -dy * k)
  }

  /* Zoom is expressed as "how many times into the picture", which is the
     only version of it anybody has an intuition for. 1 is the whole of the
     shorter side; 4 is a quarter of it. The centre is held, so zooming
     does not walk the crop towards a corner. */
  const zoom = nat ? Math.min(nat.w, nat.h) / crop.side : 1
  const setZoom = (z: number) => {
    if (!nat) return
    const side = Math.min(nat.w, nat.h) / z
    setCrop((c) => {
      const cx = c.x + c.side / 2
      const cy = c.y + c.side / 2
      return {
        side,
        x: Math.max(0, Math.min(nat.w - side, cx - side / 2)),
        y: Math.max(0, Math.min(nat.h - side, cy - side / 2)),
      }
    })
  }

  return (
    <span className="pic">
      <input ref={input} type="file" accept="image/*" className="pic-input"
        onChange={(e) => { void take(e.target.files?.[0]); e.target.value = '' }} />

      {file && nat ? (
        <span className="pic-crop">
          {/* The window. `touch-action: none` in the stylesheet, or a
              drag on a phone scrolls the page instead of moving the
              picture — the pointer events never arrive. */}
          <div
            ref={box} className="pic-win" tabIndex={0} role="application"
            aria-label="drag to move the picture, arrow keys also work"
            onPointerDown={grab}
            onPointerMove={drag}
            onPointerUp={() => { was.current = null }}
            onPointerCancel={() => { was.current = null }}
            onKeyDown={(e) => {
              const step = crop.side / 12
              if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(-step, 0) }
              if (e.key === 'ArrowRight') { e.preventDefault(); nudge(step, 0) }
              if (e.key === 'ArrowUp') { e.preventDefault(); nudge(0, -step) }
              if (e.key === 'ArrowDown') { e.preventDefault(); nudge(0, step) }
            }}
          >
            <img
              src={url} alt="" draggable={false}
              style={{
                /* Percentages of the box, so the browser does the scaling
                   and nothing here needs to know the box's pixel size.
                   The crop is `side` source pixels wide and fills the box,
                   so the whole picture is w/side box-widths across. */
                width: `${(nat.w / crop.side) * 100}%`,
                height: `${(nat.h / crop.side) * 100}%`,
                left: `${(-crop.x / crop.side) * 100}%`,
                top: `${(-crop.y / crop.side) * 100}%`,
              }}
            />
            <span className="pic-ring" aria-hidden="true" />
          </div>

          <span className="pic-tools">
            <label className="pic-zoom">
              <span className="quiet">zoom</span>
              <input type="range" min={1} max={4} step={0.02} value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))} />
            </label>
            <span className="row">
              <button type="button" className="btn btn-go" disabled={busy}
                onClick={() => { void done() }}>
                {busy ? 'shrinking' : 'use this'}
              </button>
              <button type="button" className="btn" disabled={busy}
                onClick={() => {
                  if (url) URL.revokeObjectURL(url)
                  setUrl(''); setFile(null); setNat(null); setOops(null)
                }}>cancel</button>
            </span>
          </span>
        </span>
      ) : (
        /* A button, so the keyboard and a screen reader get the same thing
            the mouse does. The drop handlers sit on it rather than on a
            wrapper because the thing that lights up should be the thing
            that accepts. */
        <button
          type="button"
          className={over ? 'pic-drop is-over' : 'pic-drop'}
          onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true) }}
          onDragEnter={(e) => { e.preventDefault(); setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            void take(e.dataTransfer.files?.[0])
          }}
        >
          {value
            ? <img className="face" src={value} alt="" />
            : <span className="pic-drop-icon" aria-hidden="true">
                <Nobody />
              </span>}
          <span className="pic-drop-say">
            {value ? 'drop another, or click to choose' : 'drop a picture here, or click to choose'}
          </span>
        </button>
      )}

      {value && !file && onClear && (
        <button type="button" className="tiny" onClick={onClear}>remove</button>
      )}
      {oops && <span className="oops pic-oops">{oops}</span>}
    </span>
  )
}

/**
 * A password box that no keychain recognises.
 *
 * `type="text"` with `-webkit-text-security` masks the characters without
 * the field being a password field, which is the only thing that reliably
 * stops Safari offering to save it — `autocomplete="off"` on a real
 * password input is ignored by every major browser on purpose.
 *
 * It is a downgrade and worth knowing as one. Nobody's password manager
 * will offer to fill this either, which pushes people towards something
 * short they can remember, and a screen reader no longer announces the
 * field as a password so somebody using one is not told their typing is
 * hidden. Asked for deliberately; not a pattern to copy onto a real login.
 */
function Hush({ noPaste, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { noPaste?: boolean }) {
  /* Paste, drop and autofill all refused on the confirm box, which is the
     only way the box means anything: copying the first field into the
     second confirms that you can copy, not that you know what you typed.
     Someone determined can still get round it; the point is to stop the
     thoughtless paste that makes the check a formality. */
  const block = noPaste
    ? {
      onPaste: (e: React.ClipboardEvent<HTMLInputElement>) => e.preventDefault(),
      onDrop: (e: React.DragEvent<HTMLInputElement>) => e.preventDefault(),
    }
    : {}
  return (
    <input
      {...props}
      {...block}
      type="text"
      className="hush"
      autoComplete="off"
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
      data-1p-ignore
      data-lpignore="true"
    />
  )
}

/** The mark on a field you cannot leave empty. */
function Req() { return <b className="req" aria-hidden="true">*</b> }

/**
 * A password box with an eye you hold down to look.
 *
 * Held, not toggled, and that is the safer of the two: a toggle leaves the
 * password on screen until somebody remembers to turn it off, which on a
 * laptop in a dorm is exactly the moment they get up to make tea. Holding
 * cannot be forgotten — letting go is the whole of the undo.
 *
 * Since the field is `type="text"` masked by CSS (see Hush), showing it is
 * simply dropping that one property, with nothing to swap and no cursor
 * jump.
 *
 * The keyboard gets the same gesture through keydown/keyup on space and
 * enter, with the default prevented so the browser's own click-on-space
 * does not fire a submit. Without it the eye is a control only a mouse can
 * use, which on a form that refuses pasting would leave a keyboard user
 * with no way to check what they typed at all.
 */
function Secret({
  noPaste, label, ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { noPaste?: boolean; label: string }) {
  const [shown, setShown] = useState(false)
  const show = () => setShown(true)
  const hide = () => setShown(false)

  return (
    <span className={shown ? 'secret is-shown' : 'secret'}>
      <Hush noPaste={noPaste} aria-label={label} {...props} />
      <button
        type="button"
        className="eye"
        aria-label={`hold to show the ${label}`}
        onPointerDown={show}
        onPointerUp={hide}
        onPointerLeave={hide}
        onPointerCancel={hide}
        onBlur={hide}
        onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); show() } }}
        onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); hide() } }}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"
          fill="none" stroke="currentColor" strokeWidth="1.7"
          strokeLinecap="round" strokeLinejoin="round">
          <path d="M1.8 12S5.6 5.5 12 5.5 22.2 12 22.2 12 18.4 18.5 12 18.5 1.8 12 1.8 12Z" />
          <circle cx="12" cy="12" r="3.1" />
          {!shown && <path d="M3.5 3.5 20.5 20.5" />}
        </svg>
      </button>
    </span>
  )
}

/* ------------------------------------------------------------ the door */

function Door({ wall }: { wall: Wall }) {
  const [mode, setMode] = useState<'in' | 'new'>('in')
  const [handle, setHandle] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [username, setUsername] = useState('')
  const [display, setDisplay] = useState('')
  const [bio, setBio] = useState('')
  const [avatar, setAvatar] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)

  const go = async (e: React.FormEvent) => {
    e.preventDefault()
    if (mode === 'new' && password !== again) {
      setSaid('the two passwords do not match')
      return
    }
    setBusy(true)
    setSaid(null)
    try {
      if (mode === 'new') await wall.join(email, password, username, display, bio, avatar)
      else await wall.enter(handle, password)
    } catch (err) { setSaid(plainly(err)) } finally { setBusy(false) }
  }

  return (
    <form className="door" onSubmit={go}>
      <div className="door-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'in'}
          className={mode === 'in' ? 'door-tab is-here' : 'door-tab'}
          onClick={() => { setMode('in'); setSaid(null) }}>sign in</button>
        <button type="button" role="tab" aria-selected={mode === 'new'}
          className={mode === 'new' ? 'door-tab is-here' : 'door-tab'}
          onClick={() => { setMode('new'); setSaid(null) }}>new here</button>
      </div>

      {mode === 'in' ? (
        <label className="field">
          <span>name or email</span>
          <input value={handle} onChange={(e) => setHandle(e.target.value)}
            autoComplete="off" autoCapitalize="off" spellCheck={false} required />
        </label>
      ) : (
        <>
          <label className="field">
            <span>email <Req /></span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
              autoComplete="off" required />
          </label>
          <label className="field">
            <span>username <Req /> <i className="warn">— you cannot change this</i></span>
            <input value={username} onChange={(e) => setUsername(e.target.value)}
              autoComplete="off" autoCapitalize="off" spellCheck={false}
              minLength={2} maxLength={24} required />
          </label>
          <label className="field">
            <span>display name <Req /></span>
            <input value={display} onChange={(e) => setDisplay(e.target.value)}
              autoComplete="off" minLength={1} maxLength={24} required />
          </label>
          <label className="field">
            <span>bio</span>
            <input value={bio} onChange={(e) => setBio(e.target.value)} maxLength={140} />
          </label>
          <label className="field">
            <span>pic</span>
            <PicField value={avatar} onPick={setAvatar}
              onClear={() => setAvatar('')} />
          </label>
        </>
      )}

      <label className="field">
        <span>password <Req /></span>
        <Secret label="password" value={password}
          onChange={(e) => setPassword(e.target.value)} minLength={6} required />
      </label>

      {mode === 'new' && (
        <label className="field">
          <span>password again <Req /></span>
          <Secret noPaste label="password again" value={again}
            onChange={(e) => setAgain(e.target.value)} minLength={6} required />
        </label>
      )}

      <p className="row">
        <button type="submit" className="btn btn-go" disabled={busy}>
          {busy ? 'one moment' : mode === 'new' ? 'join' : 'sign in'}
        </button>
        {said && <span className="oops">{said}</span>}
      </p>
    </form>
  )
}

/**
 * The waiting room.
 *
 * A new account is a request, not a membership — so this is the whole of
 * flutterer until a moderator lets you in. No tabs above it and no feed
 * below it, because there is nothing behind them: the policies in
 * supabase/schema.sql answer a pending token with an empty room rather
 * than with a timeline the page then has to hide.
 *
 * That ordering is the point. A page that showed the floots and disabled
 * the composer would be asking a stranger politely; this has nothing to
 * ask them for.
 *
 * `check again` rather than a poll. Being let in happens at human speed,
 * on the other side of a conversation that is probably happening
 * elsewhere, and a timer that fires every few seconds for an hour is a
 * worse answer to that than a button somebody presses when they have
 * reason to.
 */
function Waiting({ me, wall }: { me: Person; wall: Wall }) {
  const [looking, setLooking] = useState(false)
  const [said, setSaid] = useState<string | null>(null)

  const look = async () => {
    setLooking(true); setSaid(null)
    try {
      await wall.recheck()
      /* If it worked, this component is already gone. Still here means it
         did not, and saying nothing would read as a dead button. */
      setSaid('still waiting')
    } catch (e) { setSaid(plainly(e)) } finally { setLooking(false) }
  }

  return (
    <div className="card waiting">
      <Face who={me} size="lg" />
      <h3 className="waiting-head">account pending approval from ivan</h3>
      <div className="waiting-who">
        <Names who={me} />
        {me.bio && <p className="mine-bio">{me.bio}</p>}
      </div>
      <p className="waiting-say">
        your account is made and it is yours. flutterer opens once ivan has
        let you in — until then there is nothing here to see, and that is
        the database saying so rather than this page being coy.
      </p>
      <p className="row">
        <button type="button" className="btn btn-go" disabled={looking}
          onClick={() => { void look() }}>
          {looking ? 'looking' : 'check again'}
        </button>
        <button type="button" className="btn" onClick={wall.leave}>sign out</button>
        {said && <span className="quiet">{said}</span>}
      </p>
    </div>
  )
}

/**
 * Fetch it all again, without reloading the page.
 *
 * Everything here arrives on a timer of nobody's: a floot somebody else
 * wrote, a vote, a friend request, a message. There is no socket and no
 * poll — a deliberate choice at this size, since five people do not need
 * a live connection — so the honest answer is a button that says it is
 * the one you press.
 *
 * `recheck` rather than `refresh`, because it asks who you are as well:
 * being let in is the one change where the page you want is a different
 * page, not the same one with more in it.
 */
function Again({ wall }: { wall: Wall }) {
  const [spinning, setSpinning] = useState(false)

  const go = async () => {
    setSpinning(true)
    try { await wall.recheck() } finally { setSpinning(false) }
  }

  return (
    <button
      type="button"
      className={spinning ? 'again is-spinning' : 'again'}
      aria-label="fetch it all again"
      title="refresh"
      disabled={spinning}
      onClick={() => { void go() }}
    >
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"
        fill="none" stroke="currentColor" strokeWidth="2.1"
        strokeLinecap="round" strokeLinejoin="round">
        <path d="M20.9 12a8.9 8.9 0 1 1-2.6-6.3" />
        <path d="M20.9 3.3v5.8h-5.8" />
      </svg>
    </button>
  )
}

/* ---------------------------------------------------------------- me */

/**
 * Me, in the corner.
 *
 * The profile used to be a full-width card above the timeline, which put
 * a picture of the reader between them and the thing they came to read. Up
 * here it is a chip: face, name, and a press to open the rest. Pushed to
 * the right end of the row by the stylesheet rather than by a spacer, so
 * the tabs stay grouped at the left where they are scanned from.
 */
function MeChip({ wall, open, onOpen }: { wall: Wall; open: boolean; onOpen: () => void }) {
  const me = wall.me
  if (me === undefined) return <span className="quiet me-chip-quiet">signing in…</span>
  if (me === null) {
    return (
      <span className="quiet me-chip-quiet">
        no profile.{' '}
        <button type="button" className="tiny" onClick={wall.leave}>sign out</button>
      </span>
    )
  }
  return (
    <button type="button" className={open ? 'me-chip is-here' : 'me-chip'}
      aria-pressed={open} onClick={onOpen}>
      <Face who={me} />
      <span className="me-chip-name">{me.display}</span>
      {me.is_mod && wall.modOn && <span className="mod-tag">mod</span>}
    </button>
  )
}

/**
 * The profile, open.
 *
 * Its own component, mounted with a key, and both of those are the fix for
 * a real bug. The fields used to be state in the parent, seeded by the
 * handler on an "edit" button — and when the profile moved into a panel
 * that opens directly, nothing seeded them any more. They rendered as
 * empty strings, and saving a new display name wrote those empties over
 * the bio and the picture.
 *
 * Initialising from props cannot drift that way: the form does not exist
 * until there is a profile to fill it from, and `key={me.id}` means a
 * different person gets a different form rather than the last one's
 * leftovers. An effect that copied `me` into state on every change would
 * have worked too, and would also have thrown away whatever was half
 * typed each time the feed refreshed.
 */
function Edit({ me, wall }: { me: Person; wall: Wall }) {
  const [display, setDisplay] = useState(me.display)
  const [bio, setBio] = useState(me.bio)
  const [avatar, setAvatar] = useState(me.avatar)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setSaid(null)
    try { await wall.edit(display, bio, avatar); setSaid('saved') }
    catch (err) { setSaid(plainly(err)) } finally { setBusy(false) }
  }

  return (
    <div className="card mine">
      <Face who={{ display, avatar }} size="lg" />
      <div className="mine-who">
        <Names who={me} />
        {bio && <p className="mine-bio">{bio}</p>}
      </div>
      <p className="row">
        <button type="button" className="btn" onClick={wall.leave}>sign out</button>
      </p>

      {/* Only shown to somebody who has the power to hide. Off, the page
          is the one everybody else sees — including your own flag, which
          stops saying mod. */}
      {wall.isMod && (
        <p className="modswitch">
          <label>
            <input type="checkbox" checked={wall.modOn}
              onChange={(e) => wall.flipMod(e.target.checked)} />
            mod mode
          </label>

        </p>
      )}

      <form className="mine-edit" onSubmit={save}>
        <label className="field">
          <span>display name <Req /></span>
          <input value={display} onChange={(e) => setDisplay(e.target.value)}
            maxLength={24} minLength={1} required />
        </label>
        <label className="field">
          <span>bio</span>
          <input value={bio} onChange={(e) => setBio(e.target.value)} maxLength={140} />
        </label>
        <label className="field">
          <span>pic</span>
          <PicField value={avatar} onPick={setAvatar}
            onClear={() => setAvatar('')} />
        </label>
        <p className="row">
          <button type="submit" className="btn btn-go" disabled={busy}>
            {busy ? 'saving' : 'save'}
          </button>
          {said && <span className={said === 'saved' ? 'quiet' : 'oops'}>{said}</span>}
        </p>
      </form>
    </div>
  )
}

function Mine({ wall }: { wall: Wall }) {
  const me = wall.me
  if (!me) return null
  return <Edit key={me.id} me={me} wall={wall} />
}

/* ------------------------------------------------------------- a floot */

function Bubble() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.6 9.6 0 0 1-2.9-.4L3 21l1.6-4.6A8 8 0 0 1 3.6 11.5 8.4 8.4 0 0 1 12 3.1a8.4 8.4 0 0 1 9 8.4Z" />
    </svg>
  )
}

/**
 * The karma column, under the face.
 *
 * Arrows above the number, and the number itself a control — because the
 * names behind it are the interesting part. Who thought this was good, and
 * who did not.
 *
 * Pressing the arrow you already pressed takes the vote back. That lives in
 * lib/wall where it belongs; this only says which way it was pressed.
 */
function Karma({ note, wall, open, onOpen }: {
  /* The two fields it reads, so a comment qualifies without being a
     floot. It was `Note`, which is thirty fields of which it used two. */
  note: { id: number; karma: number }
  wall: Wall; open: boolean; onOpen: () => void
}) {
  const mine = wall.myVote.get(note.id)
  const [said, setSaid] = useState<string | null>(null)

  const cast = async (want: 1 | -1) => {
    setSaid(null)
    try { await wall.vote(note.id, want) } catch (e) { setSaid(plainly(e)) }
  }

  return (
    <div className="karma">
      <button type="button" aria-label="upvote" disabled={!wall.me}
        className={mine === 1 ? 'arrow is-up' : 'arrow'}
        onClick={() => { void cast(1) }}>▲</button>

      <button type="button" className={open ? 'karma-n is-on' : 'karma-n'}
        aria-expanded={open} aria-label={`${note.karma} karma, see who voted`}
        onClick={onOpen}>{note.karma}</button>

      <button type="button" aria-label="downvote" disabled={!wall.me}
        className={mine === -1 ? 'arrow is-down' : 'arrow'}
        onClick={() => { void cast(-1) }}>▼</button>

      {said && <span className="oops">{said}</span>}
    </div>
  )
}

/**
 * Who voted, over the page.
 *
 * Lifted out of Floot so a comment can have it too rather than a second
 * copy of it — the panel is forty lines of lists, splits, invented bots
 * and a moderator's form, and two of those drift apart the week after
 * they are written.
 *
 * It takes the three fields it actually reads, so a floot and a comment
 * both satisfy it without either pretending to be the other.
 */
function Voters({ what, wall, onClose }: {
  what: { id: number; karma: number; karma_fudge: number }
  wall: Wall
  onClose: () => void
}) {
  const [fudge, setFudge] = useState(String(what.karma_fudge))
  const [said, setSaid] = useState<string | null>(null)

  const run = async (job: Promise<void>) => {
    setSaid(null)
    try { await job } catch (e) { setSaid(plainly(e)) }
  }

  const votes = wall.voters.filter((v) => v.note_id === what.id)
  const realUp = votes.filter((v) => v.vote === 1)
  const realDown = votes.filter((v) => v.vote === -1)

  /**
   * The bots a moderator's adjustment stands for.
   *
   * Invented here and nowhere else — there are no rows for these, and the
   * two lists keep the real voters first and in front. That is the point
   * of `karma_fudge` being a column of its own rather than fake votes: a
   * number can be made to say anything, and the people behind it are
   * still only the ones who pressed an arrow. The bots are what the
   * difference looks like, named so nobody mistakes them for anybody.
   */
  const SHOWN = 40
  const bots = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({
    voter: `bot${from + i}`,
    username: `bot${from + i}`,
    display: `Bot ${from + i}`,
    avatar: '',
    bot: true,
  }))

  /* Where the real people stop. The list is already built real-first, but
     "first" only tells a reader anything if they can see where the line
     is — otherwise a row of faces is a row of faces and Bot 3 reads as
     somebody's username. */
  const edge = (real: number, fake: number) =>
    real > 0 && fake > 0 ? real : -1
  const adj = what.karma_fudge
  const up = [...realUp, ...(adj > 0 ? bots(Math.min(adj, SHOWN), 1) : [])]
  const down = [...realDown, ...(adj < 0 ? bots(Math.min(-adj, SHOWN), 1) : [])]
  /* A moderator can type 400. Forty faces is already more than anybody
     reads, and four hundred is a page of them. */
  const moreUp = adj > SHOWN ? adj - SHOWN : 0
  const moreDown = -adj > SHOWN ? -adj - SHOWN : 0

  return (
        <Sheet onClose={() => onClose()} label="who voted">
          <div className="flutter-pop">
            <p className="sheet-eyebrow">{what.karma} karma</p>
            <h2 className="sheet-title">who voted</h2>

            <div className="pop-votes">
              <div className="pop-box">
                <span className="pop-head">▲ up · {realUp.length + Math.max(adj, 0)}</span>
                {up.length === 0 ? <p className="quiet">nobody</p> : (
                  <ul className="pop-list">
                    {up.map((v, i) => (
                      <Fragment key={v.voter}>
                        {i === edge(realUp.length, up.length - realUp.length) && (
                          <li className="pop-split" aria-hidden="true" />
                        )}
                        <li>
                          <Face who={v} />
                          <Names who={{ display: v.display, username: v.username }} />
                        </li>
                      </Fragment>
                    ))}
                    {moreUp > 0 && <li className="quiet">and {moreUp} more bots</li>}
                  </ul>
                )}
              </div>
              <div className="pop-box">
                <span className="pop-head">▼ down · {realDown.length + Math.max(-adj, 0)}</span>
                {down.length === 0 ? <p className="quiet">nobody</p> : (
                  <ul className="pop-list">
                    {down.map((v, i) => (
                      <Fragment key={v.voter}>
                        {i === edge(realDown.length, down.length - realDown.length) && (
                          <li className="pop-split" aria-hidden="true" />
                        )}
                        <li>
                          <Face who={v} />
                          <Names who={{ display: v.display, username: v.username }} />
                        </li>
                      </Fragment>
                    ))}
                    {moreDown > 0 && <li className="quiet">and {moreDown} more bots</li>}
                  </ul>
                )}
              </div>
            </div>

            {/* Shown with its parts, so a moderator can see what they are
                overriding rather than only the total — and so the two
                lists above stay the people who actually pressed an arrow,
                whatever the number ends up saying. */}
            {wall.mod && (
              <form className="fudge" onSubmit={async (e) => {
                e.preventDefault()
                await run(wall.modKarma(what.id, Number(fudge) || 0))
              }}>
                <label className="field">
                  <span>moderator adjustment</span>
                  <input type="number" value={fudge}
                    onChange={(e) => setFudge(e.target.value)} />
                </label>
                <p className="row">
                  <button type="submit" className="modbtn">set</button>
                </p>
              </form>
            )}

            {said && <p className="oops">{said}</p>}
          </div>
        </Sheet>
  )
}

/**
 * One comment, with the same two powers its parent floot has.
 *
 * Its own component because the editor needs somewhere to keep a draft,
 * and a thread of ten comments sharing one `editing` in the parent would
 * open ten editors. Keyed by id in the list above, so a refresh that
 * reorders nothing does not move anybody's half-typed sentence.
 *
 * A comment is a row in wall_notes like any other, so `notes_change`
 * already allowed its author to rewrite it; it was the only one of the
 * three with no button at all for doing so.
 */
function Said({ said, wall }: { said: Comment; wall: Wall }) {
  const mine = wall.me?.id === said.author
  const [votesUp, setVotesUp] = useState(false)
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState(said.body)
  const [oops, setOops] = useState<string | null>(null)

  const run = async (job: Promise<void>) => {
    setOops(null)
    try { await job } catch (e) { setOops(plainly(e)) }
  }

  return (
    <li className="said">
      {/* The same column as a floot's, narrower. A comment is a thing
          somebody said, so it can be agreed with — and the arrows were
          always allowed by the policy; only the number was missing from
          the view. See the comment-voting section of the schema. */}
      <div className="said-left">
        <Face who={said} />
        {/* `?? 0` for the hour between pushing this and running the
            schema: until wall_comments selects the sum, every comment
            arrives without the field and the arrows would sit under the
            word `undefined`. */}
        <Karma note={{ id: said.id, karma: said.karma ?? 0 }} wall={wall}
          open={votesUp} onOpen={() => setVotesUp((v) => !v)} />
      </div>

      <div className="said-body">
        <p className="floot-head">
          <Names who={shown(wall, said, said.author)} />
          <span className="floot-when">{stamp(said.posted)}</span>
          <Edited wall={wall} kind="note" id={said.id}
            by={said.edited_by} at={said.edited_at}
            who={said.display} when={said.posted} now={said.body} />
        </p>

        {editing ? (
          <form className="floot-edit" onSubmit={async (e) => {
            e.preventDefault()
            await run(wall.rewrite(said.id, body).then(() => setEditing(false)))
          }}>
            <textarea value={body} onChange={(e) => setBody(e.target.value)}
              rows={2} maxLength={1000} aria-label="rewrite this comment" />
            <p className="row">
              <button type="submit" className="btn btn-go">save</button>
              <button type="button" className="btn"
                onClick={() => { setBody(said.body); setEditing(false) }}>cancel</button>
            </p>
          </form>
        ) : (
          <p className="floot-text">{said.body}</p>
        )}

        {(mine || wall.mod) && !editing && (
          <p className="floot-acts">
            <button type="button" className={mine ? 'act' : 'modbtn'}
              onClick={() => setEditing(true)}>edit</button>
            <button type="button" className="act act-drop"
              onClick={() => { void run(wall.unsay(said.id)) }}>delete</button>
          </p>
        )}
        {oops && <p className="oops">{oops}</p>}
      </div>

      {votesUp && (
        <Voters
          what={{ id: said.id, karma: said.karma ?? 0, karma_fudge: said.karma_fudge ?? 0 }}
          wall={wall} onClose={() => setVotesUp(false)} />
      )}
    </li>
  )
}

function Floot({ note, wall }: { note: Note; wall: Wall }) {
  const [editing, setEditing] = useState(false)
  const [quoting, setQuoting] = useState(false)
  const [quote, setQuote] = useState('')
  /* The comments open under the floot; the votes open over the page. A
     list of names is a glance, not a place — it wants to be dismissed
     rather than scrolled past, which is what an overlay is for. */
  const [talking, setTalking] = useState(false)
  const [votesUp, setVotesUp] = useState(false)
  const [reply, setReply] = useState('')
  const [body, setBody] = useState(note.body)
  const [said, setSaid] = useState<string | null>(null)

  const mine = wall.me?.id === note.author
  const kids = wall.comments.filter((c) => c.reply_to === note.id)
  const quoted = note.refloot_of !== null && note.quoted_username

  const run = async (job: Promise<void>) => {
    setSaid(null)
    try { await job } catch (e) { setSaid(plainly(e)) }
  }

  return (
    <li className="floot">
      <div className="floot-left">
        <Face who={note} />
        <Karma note={note} wall={wall} open={votesUp}
          onOpen={() => setVotesUp((v) => !v)} />
      </div>

      <div className="floot-body">
        <p className="floot-head">
          <Names who={shown(wall, note, note.author)} />
          <span className="floot-when">{stamp(note.posted)}</span>
          <Edited wall={wall} kind="note" id={note.id}
            by={note.edited_by} at={note.edited_at}
            who={note.display} when={note.posted} now={note.body} />
        </p>

        {quoted && !note.body && <p className="floot-did">reflooted</p>}

        {editing ? (
          <form className="floot-edit" onSubmit={async (e) => {
            e.preventDefault()
            await run(wall.rewrite(note.id, body).then(() => setEditing(false)))
          }}>
            <textarea value={body} onChange={(e) => setBody(e.target.value)}
              rows={3} maxLength={1000} aria-label="rewrite this floot" />
            <p className="row">
              <button type="submit" className="btn btn-go">save</button>
              <button type="button" className="btn"
                onClick={() => { setBody(note.body); setEditing(false) }}>cancel</button>
            </p>
          </form>
        ) : (
          note.body && <p className="floot-text">{note.body}</p>
        )}

        {quoted && (
          <blockquote className="quoted">
            <Face who={{ display: note.quoted_display ?? '?', avatar: note.quoted_avatar ?? '' }} />
            <span className="quoted-body">
              <Names who={{
                display: note.quoted_display ?? '?',
                username: note.quoted_username ?? '?',
              }} />
              <span className="quoted-text">{note.quoted_body}</span>
            </span>
          </blockquote>
        )}

        <p className="floot-acts">
          <button type="button"
            className={quoting ? 'act act-refloot is-on' : 'act act-refloot'}
            disabled={!wall.me} aria-expanded={quoting}
            onClick={() => { setSaid(null); setQuoting((q) => !q) }}>
            ⇄ <b>{note.refloots}</b>
          </button>

          <button type="button"
            className={talking ? 'act act-open is-on' : 'act act-open'}
            aria-expanded={talking} onClick={() => setTalking((t) => !t)}>
            <Bubble /> <b>{note.comments}</b>
          </button>

          {/* Your own, full stop — and the second half of that sentence
              was missing for a commit. `notes_change` was widened to
              `wall_mod() or auth.uid() = author`, the trigger was taught
              to stamp an author's own edit, the commit said "authors can
              edit their own", and this line still asked whether you were
              a moderator. A member could rewrite their own floot with one
              PATCH and had no button for it; measured from a test
              account, which edited its own 200 and was handed an empty
              list when it reached for somebody else's.

              Mod mode does not touch it, because it never was a moderator
              power: the switch hides what you can do to other people's
              things, and this is yours. Same reason the button stays
              plain while the one over a stranger's floot is rainbow. */}
          {(mine || wall.mod) && !editing && (
            <button type="button" className={mine ? 'act' : 'modbtn'}
              onClick={() => setEditing(true)}>edit</button>
          )}
          {(mine || wall.mod) && !editing && (
            <button type="button" className="act act-drop"
              onClick={() => { void run(wall.unsay(note.id)) }}>delete</button>
          )}
        </p>

        {quoting && (
          <form className="quoting" onSubmit={async (e) => {
            e.preventDefault()
            await run(wall.refloot(note.id, quote.trim()).then(() => {
              setQuote(''); setQuoting(false)
            }))
          }}>
            <textarea value={quote} onChange={(e) => setQuote(e.target.value)}
              rows={2} maxLength={1000} placeholder="add something, or don't"
              aria-label="say something with your refloot" />
            <p className="row">
              <button type="submit" className="btn btn-go">refloot</button>
              <button type="button" className="btn"
                onClick={() => { setQuote(''); setQuoting(false) }}>cancel</button>
            </p>
          </form>
        )}

        {/* Over the page, not under the floot. A list of names is a
            glance: you open it, you look, you dismiss it — which is an
            overlay, and this is the site's own one, so escape and the
            scrim and the focus return all behave the way they do
            everywhere else.

            The portal puts it in <body>, outside .friends, so none of the
            page's font or lower case reaches it by inheritance. Hence the
            wrapper. */}
        {votesUp && (
          <Voters what={note} wall={wall} onClose={() => setVotesUp(false)} />
        )}

        {talking && (
          <div className="inside">
            {kids.length === 0 && <p className="quiet">nothing yet</p>}
            <ul className="inside-list">
              {kids.map((c) => <Said key={c.id} said={c} wall={wall} />)}
            </ul>

            {wall.me && (
              <form className="quoting" onSubmit={async (e) => {
                e.preventDefault()
                if (!reply.trim()) return
                await run(wall.say(reply.trim(), note.id).then(() => setReply('')))
              }}>
                <textarea value={reply} onChange={(e) => setReply(e.target.value)}
                  rows={2} maxLength={1000} placeholder="say something back"
                  aria-label="your comment" />
                <p className="row">
                  <button type="submit" className="btn btn-go" disabled={!reply.trim()}>
                    comment
                  </button>
                </p>
              </form>
            )}
          </div>
        )}

        {said && <p className="oops">{said}</p>}
      </div>
    </li>
  )
}

/* ------------------------------------------------------- the network */

/**
 * Everyone, as a graph.
 *
 * A circle rather than a force simulation, and that is a choice about
 * honesty as much as about effort. A spring layout on eight nodes settles
 * somewhere arbitrary, moves every time the page loads, and invites a
 * reader to see meaning in a distance that has none. On a circle every
 * node is equally placed, the only thing that carries information is which
 * chords exist, and it is the same picture every time.
 *
 * Hovering lifts one person out: their chords go solid, their friends stay
 * lit, everyone else dims. That is the whole interaction, and it answers
 * "who does this person know" without a click or a second view.
 *
 * Deliberately not 2010s — no bevel, no gradient. Hairlines and one red,
 * which is the rest of the site.
 */
function Graph({
  wall, lit, onLit, onPick, picked, onNode, person, onBlank,
}: {
  wall: Wall
  lit: string | null
  onLit: (id: string | null) => void
  /** A moderator clicking an edge; absent for everybody else. */
  onPick?: (bond: Bond) => void
  picked?: Bond | null
  /** Clicking somebody opens their bar. */
  onNode?: (id: string) => void
  person?: string | null
  /** A click on the empty field, which lets go of whatever was selected. */
  onBlank?: () => void
}) {
  const folk = wall.folk
  /* Every bond, accepted or not. A pending one is drawn dashed with an
     arrowhead — the line is there because somebody asked, it is not solid
     because nobody has answered, and it points at whoever has to answer.
     
     THE ASKS ARE EVERYBODY'S NOW. They used to be yours alone: `bonds_read`
     let an accepted bond through to the room and a pending one through to
     its two people, so the dashed lines on this graph were always your own
     and the picture was different for each person looking at it. Ivan
     asked for them to be shown to everybody, so the policy was widened and
     the graph is now the same picture for every member — which also means
     an unanswered request is something the room can see, and the legend
     below says `asked` to anybody, not just to the asker. */
  const edges = wall.bonds

  if (folk.length < 2) {
    return <p className="quiet graph-bare">a graph needs two people</p>
  }

  const R = 140
  const PAD = 34
  const size = (R + PAD) * 2

  const at = new Map(folk.map((p, i) => {
    /* Starting at the top and going clockwise, so the order on screen
       matches the order people joined rather than looking shuffled. */
    const a = (i / folk.length) * Math.PI * 2 - Math.PI / 2
    return [p.id, { x: R + PAD + Math.cos(a) * R, y: R + PAD + Math.sin(a) * R }]
  }))

  /* Who is lit: the hovered person and everyone they know. */
  const near = new Set<string>()
  if (lit) {
    near.add(lit)
    for (const e of edges) {
      /* Accepted only. Somebody you have asked is not yet somebody you
         know, and lighting them as though they were would overstate it. */
      if (!e.yes) continue
      if (e.asker === lit) near.add(e.asked)
      if (e.asked === lit) near.add(e.asker)
    }
  }
  const dim = (id: string) => lit !== null && !near.has(id)

  return (
    <figure className="graph">
      {/* A click that lands on the field rather than on anything in it
          lets go. The lines and the nodes stop the event, so "off a line"
          means exactly that — and it is on the svg rather than the figure
          so the legend and the button in the corner are not a way to
          deselect by accident. */}
      <svg viewBox={`0 0 ${size} ${size}`} role="img"
        onClick={() => onBlank?.()}
        aria-label={`${folk.length} people and ${edges.length} friendships`}>
        <defs>
          {/* The head on a request, so a dashed line says who asked whom
              rather than only that somebody did. `auto-start-reverse` is
              not needed — these only ever point one way. */}
          <marker id="askhead" viewBox="0 0 10 10" refX="9" refY="5"
            markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0 0 10 5 0 10z" fill="#9AA3AD" />
          </marker>
          <marker id="askhead-on" viewBox="0 0 10 10" refX="9" refY="5"
            markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0 0 10 5 0 10z" fill="#C43030" />
          </marker>
          {folk.map((p) => (
            <clipPath key={p.id} id={`clip-${p.id}`}>
              <circle cx="0" cy="0" r="17" />
            </clipPath>
          ))}
          {folk.map((p) => (
            <clipPath key={`b-${p.id}`} id={`clipb-${p.id}`}>
              <circle cx="20" cy="20" r="20" />
            </clipPath>
          ))}
        </defs>

        {edges.map((e) => {
          const a = at.get(e.asker)
          const b = at.get(e.asked)
          if (!a || !b) return null

          /* An arrowhead sitting under the node it points at is an
             arrowhead nobody sees, so a directed line stops short of the
             circle rather than at its centre. 24 is the ring's 18 plus a
             little air. */
          const dx = b.x - a.x
          const dy = b.y - a.y
          const len = Math.hypot(dx, dy) || 1
          const end = e.yes
            ? b
            : { x: b.x - (dx / len) * 24, y: b.y - (dy / len) * 24 }
          const on = lit !== null && (e.asker === lit || e.asked === lit)
          const isPicked = picked?.asker === e.asker && picked?.asked === e.asked
          const cls = [
            'graph-edge', e.yes ? '' : 'is-asked',
            on ? 'is-on' : '', isPicked ? 'is-picked' : '',
          ].filter(Boolean).join(' ')
          return (
            <g key={`${e.asker}-${e.asked}`}>
              <line
                className={cls}
                x1={a.x} y1={a.y} x2={end.x} y2={end.y}
                markerEnd={e.yes ? undefined : `url(#askhead${on ? '-on' : ''})`}
                opacity={lit !== null && !on ? 0.12 : undefined}
              />
              {/* The thing you can actually hit. A 1px line is a 1px
                  target; this is the same line at 14px and invisible,
                  which is the only way a chord is clickable without
                  drawing a chord nobody would want to look at. */}
              {onPick && (
                <line
                  className="graph-hit"
                  x1={a.x} y1={a.y} x2={end.x} y2={end.y}
                  onClick={(ev) => { ev.stopPropagation(); onPick(e) }}
                >
                  <title>{`change this friendship`}</title>
                </line>
              )}
            </g>
          )
        })}

        {folk.map((p) => {
          const at_ = at.get(p.id)!
          return (
            <g
              key={p.id}
              className={[
                'graph-node',
                p.id === lit ? 'is-lit' : '',
                dim(p.id) ? 'is-dim' : '',
                p.id === person ? 'is-first' : '',
              ].filter(Boolean).join(' ')}
              onClick={(ev) => { ev.stopPropagation(); onNode?.(p.id) }}
              transform={`translate(${at_.x} ${at_.y})`}
              onMouseEnter={() => onLit(p.id)}
              onMouseLeave={() => onLit(null)}
              onFocus={() => onLit(p.id)}
              onBlur={() => onLit(null)}
              tabIndex={0}
              role="button"
              aria-label={`${p.display}, @${p.username}`}
            >
              <circle className="graph-ring" r="18" />
              {p.avatar
                ? <image href={p.avatar} x="-17" y="-17" width="34" height="34"
                    clipPath={`url(#clip-${p.id})`} preserveAspectRatio="xMidYMid slice" />
                : <g transform="translate(-17 -17) scale(0.85)" clipPath={`url(#clipb-${p.id})`}>
                    <Nobody />
                  </g>}
              <text className="graph-label" textAnchor="middle" y="33">{p.display}</text>
            </g>
          )
        })}
      </svg>
      {/* A legend instead of a sentence. Two short lines and two words
          say what a paragraph was saying, and they sit in the corner where
          a legend belongs rather than under the thing they describe. */}
      <div className="graph-corner">
        <ul className="graph-key" aria-hidden="true">
          <li><svg viewBox="0 0 26 2"><line x1="0" y1="1" x2="26" y2="1" /></svg>friends</li>
          <li><svg viewBox="0 0 26 2"><line x1="0" y1="1" x2="26" y2="1" strokeDasharray="4 4" /></svg>asked</li>
        </ul>
      </div>
    </figure>
  )
}

/**
 * The clicked edge, and what can be done to it.
 *
 * This replaced a list of every friendship. The list worked and was also a
 * second place the same information lived: the graph already draws every
 * bond, so the thing to act on is the line you can see rather than a row
 * repeating it underneath. Clicking a chord selects it; the controls apply
 * to that pair.
 *
 * The maker stays, because an edge that does not exist cannot be clicked —
 * without it a moderator could remove friendships and never make one.
 */
/**
 * Whatever is selected on the graph, and what can be done to it.
 *
 * One bar for two kinds of selection, because they are the same question
 * asked of different things: a line, or a person. Clicking either fills
 * it; clicking the empty field empties it; nothing selected means no bar
 * at all, since an empty bordered strip under the graph reads as something
 * that failed to load.
 *
 * It replaced a drawing mode — press a button, click two nodes. That
 * worked and was a mode, which is a thing a reader has to remember they
 * are in. A dropdown on a person's own bar says who it is adding a friend
 * to without being remembered.
 */
function BondBar({ wall, picked, person, onDone }: {
  wall: Wall
  picked: Bond | null
  person: string | null
  onDone: () => void
}) {
  const [add, setAdd] = useState('')
  const [said, setSaid] = useState<string | null>(null)
  const who = (id: string) => wall.folk.find((p) => p.id === id)

  const run = async (job: Promise<void>) => {
    setSaid(null)
    try { await job } catch (e) { setSaid(plainly(e)) }
  }

  const them = person ? who(person) : null

  /* Accepted bonds only. A pending request is not a friend, and the count
     is one everybody can see — `yes` rows are readable by every member,
     so this is the same number for whoever is looking. */
  const theirFriends = person
    ? wall.bonds.filter((b) => b.yes && (b.asker === person || b.asked === person))
    : []

  /* Who is left to add: not them, and nobody they already have a row with
     in either direction. Offering somebody already friends would be a
     dropdown entry whose only outcome is a duplicate-key error. */
  const spare = person
    ? wall.folk.filter((p) => p.id !== person && !wall.bonds.some(
      (b) => (b.asker === person && b.asked === p.id) || (b.asker === p.id && b.asked === person),
    ))
    : []

  if (!picked && !them && !said) return null

  return (
    <div className="bonds">
      <p className="bonds-one">
        {them && (
          <>
            <Face who={them} />
            <Names who={shown(wall, them, them.id)} />
            <span className="quiet">
              {theirFriends.length} friend{theirFriends.length === 1 ? '' : 's'}
            </span>
            {them.bio && <span className="desk-bio">{them.bio}</span>}
          </>
        )}

        {picked && (
          <>
            <span className="bonds-pair">
              {who(picked.asker)?.display ?? '?'}
              <span className="bonds-arrow">{picked.yes ? '↔' : '→'}</span>
              {who(picked.asked)?.display ?? '?'}
            </span>
            <span className="mod-acts">
              {!picked.yes && (
                <button type="button" className="modbtn is-force"
                  onClick={() => { void run(wall.modBond(picked.asker, picked.asked, true)) }}>
                  force
                </button>
              )}
              <button type="button" className="modbtn is-kill"
                onClick={() => { void run(wall.modUnbond(picked.asker, picked.asked).then(onDone)) }}>
                remove
              </button>
            </span>
          </>
        )}

        {(picked || them) && (
          <button type="button" className="act" onClick={onDone}>done</button>
        )}

        {said && <span className="oops">{said}</span>}
      </p>

      {/* A moderator giving this person a friend. The select names the
          other half; the person it is being added to is the one whose bar
          this is. */}
      {them && wall.mod && (
        <form className="bonds-make" onSubmit={async (e) => {
          e.preventDefault()
          if (!add) { setSaid('pick somebody'); return }
          await run(wall.modMakeBond(them.id, add).then(() => setAdd('')))
        }}>
          <span className="pop-head">add friend</span>
          <select value={add} onChange={(e) => setAdd(e.target.value)}
            aria-label={`add a friend for ${them.display}`}>
            <option value="">somebody…</option>
            {spare.map((p) => <option key={p.id} value={p.id}>{p.display}</option>)}
          </select>
          <button type="submit" className="modbtn" disabled={spare.length === 0}>add</button>
        </form>
      )}
    </div>
  )
}

/**
 * What has been deleted, and the way back.
 *
 * Deleting on this page no longer removes anything — `wall_bin` stamps the
 * floot and every reading view skips a stamped one, so the room sees it go
 * while the row stays. This is the one screen where those rows exist, and
 * it is a moderator's: `notes_read` hands a binned floot to a moderator and
 * to nobody else, so for everybody else the list behind this is empty and
 * the section never renders.
 *
 * It shows what the thing said, because that is the only way to decide
 * about it, and it names whoever binned it — usually the person who wrote
 * it, occasionally Ivan, and the difference matters when you are deciding
 * whether to put something back that somebody else wanted gone.
 *
 * Two ways out, and they are deliberately not alike. `restore` is a
 * toggle: the floot returns with its karma, its comments and its place in
 * the timeline, because nothing was ever taken away. `delete for good` is
 * the real DELETE, takes the replies and votes with it, and is the only
 * thing on this screen that cannot be undone — so it asks first, and the
 * question says what goes rather than repeating the button.
 */
function Bin({ wall }: { wall: Wall }) {
  const [said, setSaid] = useState<string | null>(null)
  const run = async (job: Promise<void>) => {
    setSaid(null)
    try { await job } catch (e) { setSaid(plainly(e)) }
  }

  if (!wall.mod || wall.binned.length === 0) return null

  return (
    <ul className="desk bin">
      <li className="desk-row bin-head">
        <span className="quiet">
          deleted · {wall.binned.length} {wall.binned.length === 1 ? 'floot' : 'floots'}
        </span>
      </li>
      {said && <li className="desk-row"><span className="oops">{said}</span></li>}
      {wall.binned.map((b) => (
        <li key={b.id} className="desk-row bin-row">
          <Face who={b} />
          <span className="desk-who">
            <Names who={b} />
            {/* What kind of thing it was, since the bin mixes them and a
                comment out of its thread reads like a very short floot. */}
            <span className="bin-what">
              {b.reply_to !== null ? 'a comment' : b.refloot_of !== null ? 'a refloot' : 'a floot'}
              {' · '}posted {stamp(b.posted)}
              {b.comments > 0 && <> · {b.comments} {b.comments === 1 ? 'reply' : 'replies'} under it</>}
            </span>
            <span className="bin-body">
              {b.body || <span className="was-empty">(nothing)</span>}
            </span>
            <span className="bin-when">
              deleted by {b.binned_by_display ?? 'somebody'} · {stamp(b.binned_at)}
            </span>
          </span>
          <span className="desk-acts">
            <span className="mod-acts">
              <button type="button" className="modbtn"
                onClick={() => { void run(wall.restore(b.id)) }}>restore</button>
              <button type="button" className="modbtn is-kill"
                onClick={() => {
                  const sure = window.confirm(
                    `delete ${b.display}'s ${b.reply_to !== null ? 'comment' : 'floot'} for good?`
                    + (b.comments > 0 ? ` its ${b.comments} ${b.comments === 1 ? 'reply goes' : 'replies go'} too.` : '')
                    + ' this one cannot be undone.',
                  )
                  if (sure) void run(wall.destroy(b.id))
                }}>delete for good</button>
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** How I stand with somebody, from the one row that records it. */
function standing(wall: Wall, otherId: string) {
  const me = wall.me?.id
  const row = wall.bonds.find(
    (b) => (b.asker === me && b.asked === otherId) || (b.asker === otherId && b.asked === me),
  )
  if (!row) return 'none' as const
  if (row.yes) return 'friends' as const
  return row.asker === me ? ('asked' as const) : ('asking' as const)
}

function Network({ wall }: { wall: Wall }) {
  const [said, setSaid] = useState<string | null>(null)
  const [lit, setLit] = useState<string | null>(null)
  const [picked, setPicked] = useState<Bond | null>(null)
  const [person, setPerson] = useState<string | null>(null)
  const run = async (job: Promise<void>) => {
    setSaid(null)
    try { await job } catch (e) { setSaid(plainly(e)) }
  }

  const others = wall.folk.filter((p) => p.id !== wall.me?.id)
  const bondWith = (id: string) => wall.bonds.find(
    (b) => (b.asker === wall.me?.id && b.asked === id)
      || (b.asker === id && b.asked === wall.me?.id),
  )

  return (
    <div className="network">
      {/* Edges are a moderator's to change; a person is anybody's to look
          at, so the node handler is not gated. */}
      <Graph
        wall={wall} lit={lit} onLit={setLit}
        picked={picked} onPick={wall.mod ? (b) => { setPerson(null); setPicked(b) } : undefined}
        person={person} onNode={(id) => { setPicked(null); setPerson(id) }}
        onBlank={() => { setPicked(null); setPerson(null) }}
      />
      <BondBar
        wall={wall} picked={picked} person={person}
        onDone={() => { setPicked(null); setPerson(null) }}
      />

      {/* The queue, above the room, and only to a moderator with the
          switch on. It is a list of people who are not in the graph
          below, not in the dm columns and not in anybody's feed — the
          only screen where they exist at all. */}
      {wall.mod && wall.queue.length > 0 && (
        <ul className="desk queue">
          <li className="desk-row queue-head">
            <span className="quiet">waiting to be let in</span>
          </li>
          {wall.queue.map((p) => (
            <li key={p.id} className="desk-row">
              <Face who={p} />
              <span className="desk-who">
                <Names who={p} />
                {p.bio && <span className="desk-bio">{p.bio}</span>}
              </span>
              <span className="desk-acts">
                <span className="mod-acts">
                  <button type="button" className="modbtn"
                    onClick={() => { void run(wall.modLetIn(p.id, true)) }}>let in</button>
                  {/* Turning somebody away deletes the profile, same as on
                      a member's row and with the same warning — there is
                      nothing of theirs to lose yet, but the account in
                      auth.users survives either way, so the honest word
                      for it is the one already used below. */}
                  <button type="button" className="modbtn"
                    onClick={() => {
                      const sure = window.confirm(`turn ${p.display} away from flutterer?`)
                      if (sure) void run(wall.modDropPerson(p.id))
                    }}>turn away</button>
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {/* Under the queue, because they are the same kind of screen: two
          lists that only exist for the person who can do something about
          them, above the room they are both about. */}
      <Bin wall={wall} />

      <ul className="desk">
        {said && <li className="desk-row"><span className="oops">{said}</span></li>}
        {others.length === 0 && (
          <li className="desk-row"><span className="quiet">nobody else is here yet</span></li>
        )}
        {others.map((p) => {
          const how = standing(wall, p.id)
          return (
            <li
              key={p.id}
              className={p.id === lit ? 'desk-row is-lit' : 'desk-row'}
              onMouseEnter={() => setLit(p.id)}
              onMouseLeave={() => setLit(null)}
            >
              <Face who={p} />
              <span className="desk-who"><Names who={shown(wall, p, p.id)} /></span>
              <span className="desk-acts">
                {/* A moderator's reach over this person, on this person's
                    row rather than on a desk two navigations away. Set
                    apart from the friendship controls beside them, because
                    "unfriend" undoes something of mine and "remove"
                    deletes somebody. */}
                {wall.mod && (
                  <span className="mod-acts">
                    <button type="button" className="modbtn is-rank"
                      onClick={() => { void run(wall.modAnoint(p.id, !p.is_mod)) }}>
                      {p.is_mod ? 'demote' : 'promote'}
                    </button>
                    {/* Back to the waiting room, which is the undo for
                        having let somebody in and is not `delete user`:
                        their floots, friends and messages all survive it
                        and come back with them. */}
                    <button type="button" className="modbtn is-out"
                      onClick={() => { void run(wall.modLetIn(p.id, false)) }}>
                      put out
                    </button>
                    {/* Forcing only, same as on the graph. When you are
                        already friends with somebody the row beside this
                        already offers `unfriend`, which deletes the bond —
                        a second button that half-undid it was two ways to
                        do one thing and one of them was the strange one. */}
                    {bondWith(p.id) && how !== 'friends' && (
                      <button type="button" className="modbtn is-force"
                        onClick={() => {
                          const b = bondWith(p.id)!
                          void run(wall.modBond(b.asker, b.asked, true))
                        }}>
                        force
                      </button>
                    )}
                    {/* The one action on this page that cannot be undone
                        and takes other things with it: removing somebody
                        cascades to their floots, comments, votes and
                        messages. Everything else here is a toggle. The
                        cascade is in the question because a confirm that
                        only repeats the button teaches people to press
                        through it. */}
                    <button type="button" className="modbtn is-kill"
                      onClick={() => {
                        const sure = window.confirm(
                          `remove ${p.display} from flutterer?\n\n`
                          + 'their floots, comments, votes and messages go too, and this cannot be undone.',
                        )
                        if (sure) void run(wall.modDropPerson(p.id))
                      }}>delete user</button>
                  </span>
                )}
                {how === 'none' && (
                  <button type="button" className="ask"
                    onClick={() => { void run(wall.ask(p.id)) }}>add friend</button>
                )}
                {how === 'asked' && (
                  <>
                    <span className="ask is-waiting">asked</span>
                    <button type="button" className="ask is-plain"
                      onClick={() => { void run(wall.unbond(p.id)) }}>cancel</button>
                  </>
                )}
                {how === 'asking' && (
                  <>
                    <button type="button" className="ask"
                      onClick={() => { void run(wall.accept(p.id)) }}>accept</button>
                    <button type="button" className="ask is-plain"
                      onClick={() => { void run(wall.unbond(p.id)) }}>ignore</button>
                  </>
                )}
                {how === 'friends' && (
                  <>
                    <span className="ask is-plain">already friends</span>
                    <button type="button" className="ask is-plain"
                      onClick={() => { void run(wall.unbond(p.id)) }}>unfriend</button>
                  </>
                )}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/* ----------------------------------------------------------- the dms */

/**
 * Two columns and a thread.
 *
 * From on the left, to on the right, pick one in each. This replaced a
 * list of conversations, and the reason is reach: a list can only offer
 * the pairs that already have messages in them, so a moderator browsing
 * other people's could see the ones that exist and not ask about the ones
 * that do not. Two columns offer every combination there is.
 *
 * What comes back is the conversation BOTH ways, not just from→to. A
 * thread with one side of it missing is not a thread, and the policy
 * decides what is in it: an ordinary member picking two other people gets
 * nothing, which is correct and needs no special case here.
 */
function Dms({ wall }: { wall: Wall }) {
  const me = wall.me?.id ?? ''
  const [from, setFrom] = useState(me)
  const [to, setTo] = useState('')
  const [body, setBody] = useState('')
  const [editing, setEditing] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [said, setSaid] = useState<string | null>(null)
  const who = (id: string) => wall.folk.find((p) => p.id === id)

  const run = async (job: Promise<void>) => {
    setSaid(null)
    try { await job } catch (e) { setSaid(plainly(e)) }
  }

  const pair = from && to && from !== to
  const thread = pair
    ? wall.dms.filter((d) =>
      (d.sender === from && d.getter === to) || (d.sender === to && d.getter === from))
    : []

  /* Anybody may write as themselves; a moderator may write as the person
     in the "from" column. The second is a different thing from editing —
     it invents the sending rather than changing words somebody chose — so
     the row records who really did it and the message says so. */
  const asMe = pair && from === me
  const canSend = pair && (asMe || wall.mod)

  const column = (value: string, set: (v: string) => void, label: string) => (
    <ul className="dms-col" aria-label={label}>
      {/* Nobody messages themselves, and the database refuses it, so the
          one person who cannot be a "to" is not offered as one. A
          moderator still sees everybody in both columns, because for them
          the pair is somebody else's. */}
      {wall.folk.filter((p) => wall.mod || p.id !== me).map((p) => (
        <li key={p.id}>
          <button type="button"
            className={p.id === value ? 'dms-pick is-here' : 'dms-pick'}
            onClick={() => { set(p.id); setEditing(null) }}>
            <Face who={p} />
            <span className="dms-pick-who">
              <Names who={shown(wall, p, p.id)} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  )

  return (
    <div className="dms">
      {/* Only a moderator gets a "from". For everybody else it is always
          themselves — the column would have had one usable row in it, and
          offering a choice that is not one is worse than not offering it.
          `from` is already seeded to me, so there is nothing to set. */}
      <div className={wall.mod ? 'dms-pickers' : 'dms-pickers is-one'}>
        {wall.mod && (
          <div>
            <span className="pop-head">from</span>
            {column(from, setFrom, 'from')}
          </div>
        )}
        <div>
          <span className="pop-head">to</span>
          {column(to, setTo, 'to')}
        </div>
      </div>

      <div className="dms-thread">
        {!pair ? (
          <p className="quiet">{wall.mod ? 'pick a from and a to' : 'pick somebody'}</p>
        ) : (
          <>
            <p className="pop-head">
              {who(from)?.display} ↔ {who(to)?.display}
            </p>
            {thread.length === 0 && <p className="quiet">nothing between them</p>}
            <ul className="dms-list">
              {thread.map((d) => (
                <li key={d.id} className={d.sender === me ? 'dm is-mine' : 'dm'}>
                  {me !== d.sender && (
                    <span className="dm-who">{who(d.sender)?.display}</span>
                  )}

                  {editing === d.id ? (
                    <form onSubmit={async (e) => {
                      e.preventDefault()
                      await run(wall.rewriteDm(d.id, draft).then(() => setEditing(null)))
                    }}>
                      <textarea value={draft} onChange={(e) => setDraft(e.target.value)}
                        rows={2} maxLength={2000} aria-label="rewrite this message" />
                      <p className="row">
                        <button type="submit" className="btn btn-go">save</button>
                        <button type="button" className="btn"
                          onClick={() => setEditing(null)}>cancel</button>
                      </p>
                    </form>
                  ) : (
                    <span className="dm-body">{d.body}</span>
                  )}

                  <span className="dm-when">
                    {stamp(d.sent)}
                    {d.forged_by && <> · sent by {who(d.forged_by)?.display ?? 'a mod'}</>}
                    {d.edited_by && <> · </>}
                    <Edited wall={wall} kind="dm" id={d.id}
                      by={d.edited_by ? (who(d.edited_by)?.display ?? 'a mod') : null}
                      at={d.edited_at}
                      who={who(d.sender)?.display ?? 'somebody'} when={d.sent}
                      now={d.body} />
                  </span>

                  {(wall.mod || d.sender === me) && editing !== d.id && (
                    <span className="dm-acts">
                      {/* The same gate as a floot's, and it was the same
                          bug: `dms_change` says `wall_mod() or auth.uid()
                          = sender`, so your own words were always yours
                          to fix and the button asked for a rank. */}
                      {(d.sender === me || wall.mod) && (
                        <button type="button"
                          className={d.sender === me ? 'act' : 'modbtn'}
                          onClick={() => { setDraft(d.body); setEditing(d.id) }}>edit</button>
                      )}
                      <button type="button" className="act act-drop"
                        onClick={() => { void run(wall.dropDm(d.id)) }}>delete</button>
                    </span>
                  )}
                </li>
              ))}
            </ul>

            {canSend && (
              <form className="row" onSubmit={async (e) => {
                e.preventDefault()
                if (!body.trim()) return
                await run(wall.sendDm(to, body.trim(), asMe ? undefined : from)
                  .then(() => setBody('')))
              }}>
                <input value={body} onChange={(e) => setBody(e.target.value)}
                  maxLength={2000}
                  placeholder={asMe ? 'message' : `as ${who(from)?.display}`}
                  aria-label="your message" />
                {/* Rainbow only when the words will not be yours. */}
                <button type="submit"
                  className={asMe ? 'btn btn-go' : 'modbtn'}
                  disabled={!body.trim()}>send</button>
              </form>
            )}

            {said && <p className="oops">{said}</p>}
          </>
        )}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ all */

export default function Wall() {
  const wall = useWall()
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string | null>(null)

  const floot = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!body.trim()) return
    setBusy(true); setSaid(null)
    try { await wall.say(body.trim()); setBody('') }
    catch (err) { setSaid(plainly(err)) } finally { setBusy(false) }
  }

  /* One screen at a time, the feed being where you land. Tabs rather than
     toggles: with three things that can each be open or shut you can have
     the network, the inbox and the desk stacked above a timeline nobody
     can see, and none of them is a thing you do while reading the other
     two. Pressing the screen you are already on does nothing, which is
     what a tab does and what a toggle does not. */
  /* No moderator screen. The powers live where the things they act on
     live — a floot's edit button is on the floot, a person's is on their
     row, a message's is on the message. A separate desk meant every
     moderator action was two navigations away from the thing it changed,
     and listed people in a second place that had to be kept in step with
     the first. */
  const [panel, setPanel] = useState<'feed' | 'friends' | 'dms' | 'me'>('feed')
  const tab = (which: typeof panel) => ({
    type: 'button' as const,
    className: panel === which ? 'btn btn-go' : 'btn',
    'aria-pressed': panel === which,
    onClick: () => setPanel(which),
  })

  return (
    <section className="flutter">
      <div className="flutter-top">
        <h2 className="flutter-name">flutterer</h2>
        {wall.inside && <Again wall={wall} />}
        {/* `inside`, not `me`. An account that is waiting has a profile
            and a working token; what it does not have is a room, so it
            does not get the tabs that lead to one. */}
        {wall.inside && (
          <>
            <button {...tab('feed')}>feed</button>
            <button {...tab('friends')}>friends</button>
            <button {...tab('dms')}>dms</button>
            {/* Pressing the chip while the profile is open closes it back
                to the feed, which is what a reader expects of the thing
                they just pressed to get here. */}
            <MeChip
              wall={wall}
              open={panel === 'me'}
              onOpen={() => setPanel((p) => (p === 'me' ? 'feed' : 'me'))}
            />
          </>
        )}
      </div>

      {!wall.signedIn && <Door wall={wall} />}

      {/* Signed in, and one of four things is true. Waiting is the new
          one; the other three were already here and are spelled out
          because a blank page is the worst of the four to meet. */}
      {/* `!wall.trouble`, because "signing in…" and "we could not ask" are
          different things and only one of them is worth waiting through. */}
      {wall.signedIn && wall.me === undefined && !wall.trouble && (
        <p className="quiet">signing in…</p>
      )}
      {wall.signedIn && wall.me === null && (
        <p className="quiet">
          this account is not on flutterer.{' '}
          <button type="button" className="tiny" onClick={wall.leave}>sign out</button>
          {' '}and join again, or ask ivan.
        </p>
      )}
      {wall.waiting && wall.me && <Waiting me={wall.me} wall={wall} />}

      {/* Somebody is at the door, said on whichever screen you are on —
          the queue itself is one press away and lives with the people. */}
      {wall.mod && wall.queue.length > 0 && panel !== 'friends' && (
        <p className="queue-note">
          <span>
            {wall.queue.length === 1
              ? 'someone is waiting to be let in'
              : `${wall.queue.length} people are waiting to be let in`}
          </span>
          <button type="button" className="modbtn"
            onClick={() => setPanel('friends')}>see them</button>
        </p>
      )}

      {wall.inside && panel === 'me' && <Mine wall={wall} />}
      {wall.inside && panel === 'friends' && <Network wall={wall} />}
      {wall.inside && panel === 'dms' && <Dms wall={wall} />}

      {wall.inside && panel === 'feed' && (
        <form className="sayer card" onSubmit={floot}>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            maxLength={1000}
            placeholder="say watchu wanna say"
            aria-label="your floot"
          />
          <p className="row">
            <span className="count">{1000 - body.length}</span>
            <button type="submit" className="btn btn-go" disabled={busy || !body.trim()}>
              {busy ? 'flooting' : 'floot'}
            </button>
            {said && <span className="oops">{said}</span>}
          </p>
        </form>
      )}

      {wall.trouble && <p className="oops">the wall is not answering: {wall.trouble}</p>}

      {panel === 'feed' && (
        !wall.inside ? (
          /* Nothing, when there is a card above already explaining why.
             "sign in to see the floots" under the waiting room would be
             advice for a thing you have already done. */
          wall.signedIn ? null : <p className="quiet">sign in to see the floots</p>
        ) : wall.notes === null ? (
          <p className="quiet">loading…</p>
        ) : wall.notes.length === 0 ? (
          <p className="quiet">nobody has flooted yet</p>
        ) : (
          <ul className="floots">
            {wall.notes.map((n) => <Floot key={n.id} note={n} wall={wall} />)}
          </ul>
        )
      )}
    </section>
  )
}
