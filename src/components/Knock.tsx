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
 * `key={wrong}` on the form is the remount-to-restart-the-animation trick,
 * and it is the one place on this site where tearing the node out is the
 * point rather than the bug: a CSS animation only runs when an element
 * acquires it, so a second wrong answer on the same node would shake
 * nothing. The focus effect runs again on the new node, which is why the
 * cursor does not go missing.
 */
export default function Knock({ onClose }: { onClose: () => void }) {
  const [said, setSaid] = useState('')
  const [wrong, setWrong] = useState(0)
  const field = useRef<HTMLInputElement>(null)
  const nav = useNavigate()

  useEffect(() => { field.current?.focus() }, [wrong])

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (say(said)) { nav('/peepeepoopoo'); return }
    setSaid('')
    setWrong((n) => n + 1)
  }

  return (
    /* mousedown rather than click to dismiss: a click that STARTS inside
       the panel and ends outside it — selecting the text you just typed
       and overshooting — is not a click on the backdrop, but it is one as
       far as a click handler is concerned. */
    <div className="knock-veil" onMouseDown={onClose}>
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
          value={said}
          onChange={(e) => setSaid(e.target.value)}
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
