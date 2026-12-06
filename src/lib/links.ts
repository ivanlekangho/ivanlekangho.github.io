/**
 * Whether an href leaves this site, and what to put on it if it does.
 *
 * WHY A TEST AND NOT A FLAG. Every link that belongs here is written
 * relative — `/papers/…`, `/scores/…`, `#main` — and every route change
 * goes through react-router rather than an `<a>`. So an absolute http(s)
 * href means exactly one thing in this codebase: somewhere else. That
 * makes it a property of the data, which can be read, rather than a flag
 * on each item that someone has to remember to set and will eventually
 * forget. A link added to portfolio.ts tomorrow gets this for free.
 *
 * `rel` is not dressing. `target="_blank"` hands the opened page a
 * `window.opener` pointing back at this tab, and that handle is enough to
 * redirect this tab out from under the reader while they are looking at
 * the other one. `noopener` cuts it; `noreferrer` cuts it as well in the
 * browsers old enough to ignore `noopener`, and keeps the referrer off the
 * request while it is there.
 *
 * mailto: is deliberately NOT included. It is not a page, it is a handoff
 * to whatever the reader's machine opens mail with, and asking for a new
 * tab first leaves an empty one behind in most browsers.
 */
export const isExternal = (href?: string) => !!href && /^https?:\/\//i.test(href)

/** Spread onto an `<a>`. Nothing at all for a link that stays here. */
export function away(href?: string) {
  return isExternal(href)
    ? { target: '_blank', rel: 'noopener noreferrer' }
    : {}
}
