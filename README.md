# ivanlekangho.github.io

My personal site. Live at <https://ivanlekangho.github.io>.

Vite, React 19, TypeScript, plain CSS. No CSS framework and no animation
library.

## Running it

```bash
npm install
npm run dev
```

```bash
npm run build      # type-check, then build to dist/
npm run preview    # serve the real build
npm run typecheck  # types only
```

## Where things are

| What | Where |
| --- | --- |
| Work, music, everything on a card | `src/data/portfolio.ts` |
| Writing | `src/content/log/*.md` |
| Every colour, size and rule | `src/styles/global.css` |
| PDFs and audio | `public/` |

## Deploying

Push to `main`. `.github/workflows/deploy.yml` builds it and publishes to
GitHub Pages.

## Adding a PDF

Scores go in `public/scores`, papers in `public/papers`. The site shows them
as page images rather than embedding a PDF viewer, so a new file needs
rendering:

```bash
npm run book-pages
```

That needs Ghostscript (`brew install ghostscript`), and the images are
committed, because the CI runner doesn't have it. Note that it deletes
`public/pages` and re-renders everything — to add one document without
rewriting the other 13MB of JPEGs, render just that file and then rebuild the
manifest alone:

```bash
gs -q -dNOPAUSE -dBATCH -dSAFER -sDEVICE=jpeg -dJPEGQ=75 -r110 \
   -dTextAlphaBits=4 -dGraphicsAlphaBits=4 \
   -sOutputFile=public/pages/papers/NAME/%03d.jpg public/papers/NAME.pdf
npm run book-pages -- --manifest-only
```
