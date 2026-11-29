/**
 * The wall.
 *
 * One clip, and room for more. The four scaffolding cards that were here
 * have been cut: they were placeholder text to stop the page opening
 * empty, and it is not empty any more.
 *
 * To add a picture: drop the file in `public/friends/` and give its `src`
 * as `/friends/<name>`. Anything the browser shows works — webp, jpg, png,
 * gif. Keep them under a megabyte or so; this page is not lazy-loaded and
 * there is no point making your friends wait.
 *
 * To add a video: same place, `clip` instead of `src`, and give a `poster`
 * as well — a still from it, same aspect — so the card holds its shape and
 * has something to show before anybody presses play. mp4 (h.264) is the
 * one format every browser agrees on; a .mov off an iPhone will play in
 * Safari and not in Firefox, so convert it.
 *
 * To add words with no picture, leave both off.
 *
 * And the rule from lib/friends, restated because this is the file where
 * it would get broken: a latch is not a lock. Nothing here about anybody
 * who has not agreed to be here, and nothing that would be bad to find on
 * the open web, because that is exactly where it is.
 */

export type Meme = {
  /** Over the top of the card, where there is one. */
  title?: string
  /** A file in `public/friends/`, as `/friends/whatever.webp`. */
  src?: string
  /** A video in `public/friends/`. Needs `poster` and `ratio` with it. */
  clip?: string
  /** A still from the clip, same shape, shown before play. */
  poster?: string
  /** The clip's aspect, as width/height — `'720 / 1280'` for a phone video.
   *  Without it the card is the wrong height until the metadata loads and
   *  then jumps, which on a page of stacked cards shoves everything below
   *  it down the screen. */
  ratio?: string
  /** The words. Under the picture, or the whole card without one. */
  say?: string
  /** Who to blame. */
  by?: string
}

export const WALL: Meme[] = [
  {
    title: 'Yoyo tricks',
    clip: '/friends/yoyo-tricks.mp4',
    poster: '/friends/yoyo-tricks.jpg',
    ratio: '720 / 1280',
  },
]
