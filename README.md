# FreeCell PWA

A complete FreeCell solitaire Progressive Web App built for iPhone portrait screens. Add it to the Home Screen and it runs full-screen and offline like a native app.

## Play

- Classic FreeCell: 8 cascades, 4 free cells, 4 foundations.
- Microsoft numbered deals `#1` and up, plus **Random Deal** and **Restart Deal**.
- Tap a movable card to smart-move it immediately (foundation, then a matching cascade, then an empty cascade, then a free cell).
- Drag a single card or a valid sequence to choose a specific destination.
- Foundations sit on the left of the top row and free cells sit on the right.
- **Undo**, **Hint**, toggleable safe auto-foundation, and **Auto** when every remaining cascade is ordered.
- Low-move scoring: start at 1000, lose 8 points for every move past 52, par 90. Moves, score, par, and time stay off the playfield and appear on the win screen and in Statistics.

## Deploy the static site

This repository is 100% static. No backend is required.

After GitHub Pages is enabled for this repository (branch `main`, folder `/`), the game is published at:

**https://rayhixson.github.io/freecell/**

All asset, manifest, and service-worker paths are relative (`./…`), so the same files also work at `/` if a custom domain is added later. A root `.nojekyll` file keeps GitHub Pages from running Jekyll on the static assets.

1. Upload the repository root to any static host:
   - GitHub Pages (this repo)
   - [Netlify Drop](https://app.netlify.com/drop)
   - Cloudflare Pages
   - Vercel
   - Any static web server
2. Open the published `https://` URL in iPhone Safari.

Local preview:

```bash
python3 -m http.server 4173
```

Then visit `http://localhost:4173`.

To preview the GitHub Pages subpath locally:

```bash
mkdir -p /tmp/gh-pages
ln -sfn "$PWD" /tmp/gh-pages/freecell
python3 -m http.server 4173 --directory /tmp/gh-pages
```

Then visit `http://localhost:4173/freecell/`.

## Add to Home Screen (iPhone)

1. Open the deployed site in **Safari**.
2. Tap the **Share** button.
3. Tap **Add to Home Screen**.
4. Confirm the name **FreeCell** and tap **Add**.
5. Launch FreeCell from the Home Screen. It opens full-screen, without Safari chrome, and continues to work offline after the first load.

## Tests

The original PWA archive documented an `npm test` suite for Microsoft deal generation (`#1`, `#617`, `#11982`), move validation, supermoves, scoring, undo and auto-foundation, hints, win detection, and stats persistence. That test runner was not included in the archive.

GitHub Pages path checks for this repo:

- Relative `./` references in `index.html`, `manifest.webmanifest`, `sw.js`, and JS/CSS
- Asset loads under `/freecell/` and `/`
- Manifest `start_url` / `scope` resolve to the app root on both layouts
- Microsoft deal `#1` opening cards match the classic layout
