# pt2 Looks build: what was built (16.12.2026, Claude)

Branch `feat/pt2-DBA_Looks_And_Embeds-Looks`. The 10 PNG files in this folder
(`2026_12_16-Look_<N>_<Name>.png`) are real renders of the booking page at
1440 x 900 in headless Chrome, from the preview page with sample times.

## The 10 looks

| # | Name | Page | Card | Heading font | Accent |
|---|---|---|---|---|---|
| 1 | Aurora | Near-black with a green, cyan and lime mesh that drifts, plus grain | Dark glass, blurred, 24 px corners | Space Grotesk | #2dffb0 |
| 2 | Riso | Cream paper with overprinted orange, yellow and blue circles, plus grain | Cream, black outline, hard offset shadow | Bricolage Grotesque | #ff4a1c |
| 3 | Blueprint | Cobalt drafting grid with dashed rings that turn slowly | Crisp white, thin blue border, 4 px corners | IBM Plex Mono | #0c37c9 |
| 4 | Noir | Black with halftone dots, one acid-lime circle and a lime bar | Sharp dark card, 2 px corners | Unbounded | #d6ff3f |
| 5 | Sorbet | Pastel coral, yellow, lilac and mint mesh that turns slowly, plus grain | Frosted light glass, 28 px corners | Fraunces | #d92e6b |
| 6 | Confetti | Off-white with a Memphis pattern (circles, triangles, squiggles) that pans | White, thick black border, hard shadow | Syne | #2a5cff |
| 7 | Dune | Terracotta sunset with a pale sun and 3 layers of dunes | Sand, soft shadow, 18 px corners | Instrument Serif | #c2452d |
| 8 | Orbit | Deep indigo space with stars, orbit rings and 2 planets that circle | Dark glass, blurred, 20 px corners | Sora | #ff6a3d |
| 9 | Poster | Swiss poster: red circle, black diagonal bar, yellow dot, black stripes | White, square, black top edge | Inter | #e3170a |
| 10 | Holo | Iridescent foil that turns, with a sheen and grain | Clear light glass, 22 px corners | Sora | #17132e |

All backgrounds are CSS gradients and inline SVG written for this project. No
photo, video or outside file is used.

## Rules the looks follow

- Text on the card passes WCAG AA (4.5:1) for body text, secondary text, links
  and button labels. A test composites the glass card over every colour its
  background can show, and over black and white for a photo or video.
- A look pins its own light or dark scheme; it does not follow the visitor's
  dark mode.
- All animation stops under `prefers-reduced-motion`.
- Fonts are served from this site (`/fonts/`); the 7 new families are OFL and
  ship with their licence text in `assets/fonts/`. No request goes to any
  other site.

## What shows where

| Thing | Booking page | Embedded page (`?embed=1`) | Confirm, booked, manage pages |
|---|---|---|---|
| Look (colours, art, font, card) | yes | yes | yes |
| Background video | yes | yes | yes |
| Logo | yes | yes | yes |
| Welcome headline and note | yes | yes | no |

Order of backgrounds when several are set: video, then photo, then background
colour, then the look's own art.

## Checks run

- `npm run typecheck`: pass.
- `npm test`: 72 files, 1260 tests pass (1173 before this build).
- `cli/`: `npm ci`, typecheck, 43 tests, build: pass.
- Not done: a click-through in a running dev server, and playing a real video
  file in a browser. The video tests use hand-built MP4 and WebM headers.
