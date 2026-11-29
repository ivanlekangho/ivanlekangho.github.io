import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { say } from '../lib/friends'

/**
 * The word, asked for.
 *
 * It appears over the red once the portrait has been clicked enough times,
 * and it is deliberately almost wordless: a label, a field, nothing that
 * explains itself. Somebody who got here by accident should not be able to
 * tell what they have found, and somebody who was told should not need to
 * be told twice.
 *
 * THE FIELD IS UNCONTROLLED, AND THAT IS THE FIX FOR A REAL BUG. It used
 * to be `value={said}` with a `useState` behind it, and the submit handler
 * read that state. Typing the word and hitting return rejected it; pasting
 * the same word and hitting return let you in. The reason is that the
 * handler is a closure over the render it was made in, so a keystroke
 * whose re-render had not committed by the time return arrived was simply
 * not in the string being checked — the last letter, usually. A paste is
 * one event with a human pause after it, so it never lost a race it was
 * not in.
 *
 * Reading `field.current.value` in the handler asks the DOM what is
 * actually in the box. Typed, pasted, autofilled, dictated or dropped in,
 * it is the same answer, and there is no render to be behind.
 *
 * `key={wrong}` on the form is the remount-to-restart-the-animation trick,
 * and it is the one place on this site where tearing the node out is the
 * point rather than the bug: a CSS animation only runs when an element
 * acquires it, so a second wrong answer on the same node would shake
 * nothing. The focus effect runs again on the new node, which is why the
 * cursor does not go missing — and the remount is also what clears the
 * field, now that nothing else is holding its value.
 */
/* How long after the panel appears a backdrop click is still part of the
   burst that opened it, and how short a gap between backdrop clicks still
   counts as hammering rather than as deciding. */
const SETTLE = 700
const BURST = 350

export default function Knock({ onClose }: { onClose: () => void }) {
  const [wrong, setWrong] = useState(0)
  const field = useRef<HTMLInputElement>(null)
  const nav = useNavigate()
  const opened = useRef(performance.now())
  const lastOff = useRef(0)

  useEffect(() => { field.current?.focus() }, [wrong])

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (say(field.current?.value ?? '')) { nav('/peepeepoopoo'); return }
    setWrong((n) => n + 1)
  }

  /**
   * A click off the panel closes it. The eleventh click of a ten-click
   * burst is not that click.
   *
   * Getting in means hammering the portrait, and nobody stops dead on
   * ten — the hand is already travelling. Those extra clicks land on a
   * backdrop that appeared underneath them a moment ago, and the panel
   * you just earned vanishes before you have read it.
   *
   * Two rules, both about momentum rather than position. Anything inside
   * SETTLE of the panel opening is the tail of the burst that opened it.
   * After that, anything arriving within BURST of the previous backdrop
   * click is still a burst — so a long spam run keeps deferring the
   * dismissal rather than racing a fixed deadline. The first unhurried
   * click off the panel closes it, which is the whole of the behaviour
   * anyone would describe.
   *
   * The timestamp updates on ignored clicks too. That is what makes the
   * second rule a rolling gap and not a fixed one.
   */
  const off = () => {
    const now = performance.now()
    const settling = now - opened.current < SETTLE
    const hammering = now - lastOff.current < BURST
    lastOff.current = now
    if (settling || hammering) return
    onClose()
  }

  return (
    /* mousedown rather than click to dismiss: a click that STARTS inside
       the panel and ends outside it — selecting the text you just typed
       and overshooting — is not a click on the backdrop, but it is one as
       far as a click handler is concerned. See `off` for why a backdrop
       mousedown does not always close. */
    <div className="knock-veil" onMouseDown={off}>
      <form
        key={wrong}
        className={wrong ? 'knock is-wrong' : 'knock'}
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <label className="knock-label" htmlFor="knock-word">
          {wrong > 2 ? 'Ask Ivan' : 'Friends only'}
        </label>
        <input
          id="knock-word"
          ref={field}
          className="knock-field"
          type="password"
          defaultValue=""
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Password"
        />
        <button className="knock-go" type="submit">Enter</button>
      </form>
    </div>
  )
}
