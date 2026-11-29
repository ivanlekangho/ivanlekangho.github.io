import { useCallback, useEffect, useRef } from 'react'

/**
 * Did that click land on the person, or on the empty air around them?
 *
 * An <img> is a rectangle and a cut-out portrait is not. Measured off the
 * alpha channel, only 37% of `ivan-ho.webp` has anybody in it — the rest
 * is the transparent margin either side of the shoulders and the band of
 * nothing above the head. A bounding-box test calls all of that a hit,
 * which is how you get stars thrown from a patch of flat red a hand's
 * width from the photograph.
 *
 * So the alpha channel is read once into a small array and sampled per
 * click. 256 columns is about four rendered pixels per sample, which is
 * far finer than the question being asked — is there a person here — and
 * costs a quarter of a megabyte rather than four.
 *
 * The image has to be same-origin or the canvas is tainted and
 * getImageData throws. This one is served from /public, so it is.
 */
const MASK_W = 256
const OPAQUE = 32

type Mask = { w: number; h: number; a: Uint8Array }

export function useAlphaHit(src: string) {
  const mask = useRef<Mask | null>(null)

  useEffect(() => {
    let dropped = false
    const img = new Image()
    img.decoding = 'async'
    img.src = src

    img.decode().then(() => {
      if (dropped || !img.naturalWidth) return
      const w = MASK_W
      const h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * w))
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.drawImage(img, 0, 0, w, h)
      const { data } = ctx.getImageData(0, 0, w, h)
      const a = new Uint8Array(w * h)
      for (let i = 0; i < a.length; i++) a[i] = data[i * 4 + 3]
      mask.current = { w, h, a }
    }).catch(() => { /* no mask; the rectangle stands in for it */ })

    return () => { dropped = true }
  }, [src])

  /**
   * The element must be the <img> itself, and its box must be the picture
   * — which it is here, because the portrait is sized by max-width and
   * max-height rather than object-fit, so there is no letterboxing inside
   * the element to correct for.
   *
   * Before the mask has decoded, anywhere inside the rectangle counts. An
   * early click that works is better than one that silently does nothing,
   * and the window where it matters is a few hundred milliseconds.
   */
  return useCallback((el: HTMLElement, clientX: number, clientY: number) => {
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) return false

    const u = (clientX - r.left) / r.width
    const v = (clientY - r.top) / r.height
    if (u < 0 || u > 1 || v < 0 || v > 1) return false

    const m = mask.current
    if (!m) return true

    const x = Math.min(m.w - 1, Math.floor(u * m.w))
    const y = Math.min(m.h - 1, Math.floor(v * m.h))
    return m.a[y * m.w + x] > OPAQUE
  }, [])
}
