/**
 * The albums.
 *
 * Three photobooks rather than one wall. A wall says "here are some
 * things"; a book says whose things they are, and that is the whole
 * difference on a page that exists for a handful of people — the album
 * someone opens is the one with their name on it.
 *
 * To add to one: drop the file in `public/friends/<album>/` and add a leaf
 * below. Give every leaf its `w` and `h`. They are not decoration: the
 * page box is reserved from them before a byte arrives, and without them
 * a lazy image has no box, 2px is never near the viewport, and the fetch
 * never fires at all. That has happened on this site before.
 *
 * Images: webp, jpg, png, gif. Keep them around 1200px on the long edge;
 * a page renders at about 420.
 *
 * Video: `clip` instead of `src`, with a `poster` — a still from it, same
 * shape. mp4 (h.264) is the one format every browser agrees on, so convert
 * a .mov rather than shipping it.
 *
 * AND THE RULE THIS FILE EXISTS TO BREAK, restated so it is in front of
 * whoever adds the next leaf. The word on the front gates the interface,
 * not the file: every photograph named here is served to anybody who has
 * the address, and the address is one line of JavaScript away from anybody
 * who looks. So a picture of somebody else goes in here when they have
 * said it can, and not before. See lib/friends.
 */

export type Leaf = {
  /** A still, as `/friends/<album>/<name>.webp`. */
  src?: string
  /** A video, instead of a still. Wants `poster` with it. */
  clip?: string
  /** The frame shown before play, for a clip. */
  poster?: string
  /** The file's own pixels. Required — see the note above. */
  w: number
  h: number
  /** For a photograph of a person, what a reader who cannot see it gets. */
  alt?: string
  /** Under the page, where there is something to say. */
  say?: string
}

export type Album = {
  slug: string
  /** On the cover, and in the list. */
  title: string
  leaves: Leaf[]
}

export const ALBUMS: Album[] = [
  {
    slug: 'me',
    title: 'me',
    leaves: [
      {
        clip: '/friends/yoyo-tricks.mp4',
        poster: '/friends/yoyo-tricks.jpg',
        w: 720,
        h: 1280,
        say: 'Yoyo tricks',
      },
    ],
  },
  {
    slug: 'zhihanna',
    title: 'zhihanna',
    leaves: [],
  },
  {
    slug: 'jaydog',
    title: 'jaydog',
    leaves: [
      {
        src: '/friends/jaydog/wig.webp',
        w: 991,
        h: 1200,
        alt: 'Jay in a long purple wig with blue and green streaks, resting his chin on his hand.',
      },
      {
        src: '/friends/jaydog/fleece.webp',
        w: 1000,
        h: 1200,
        alt: 'Jay outdoors on a bright day, chin tucked into the collar of a grey fleece jacket.',
      },
      {
        src: '/friends/jaydog/chin.webp',
        w: 1153,
        h: 1200,
        alt: 'Jay indoors by a window, smiling with his chin propped on his fist.',
      },
    ],
  },
]
