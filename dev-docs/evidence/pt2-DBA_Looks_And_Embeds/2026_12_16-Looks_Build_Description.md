# pt2 Looks build: what was built (16.12.2026, Claude)

Branch `feat/pt2-DBA_Looks_And_Embeds-Looks`. The 10 PNG files in this folder
(`2026_12_16-Look_<N>_<Name>.png`) are real renders of the booking page at
1440 x 900 in headless Chrome, from the preview page with sample times.

## The 10 looks

Style direction from the owner's reference (used as mood only, not copied, not
in the repo): vivid gradients in electric blue, cyan, magenta, violet, orange
and yellow, as big abstract shapes on a skewed canvas with a calm off-white or
near-black frame, and crisp sans-serif text.

| # | Name | Page | Card | Heading font | Accent |
|---|---|---|---|---|---|
| 1 | Fold | Blue-to-cyan sky, an orange and magenta dome, a yellow slope fading to paper | White, 22 px corners, soft shadow | Space Grotesk | #1f5eff |
| 2 | Sweep | One pale arc sweeping across hot magenta, blue and yellow wedge | Warm white, 28 px corners | Fraunces | #c81fbb |
| 3 | Sawtooth | Violet into magenta into orange, canvas cut with a saw-tooth edge | White, square, black outline, hard offset shadow | Unbounded | #7a2cff |
| 4 | Bands | Diagonal bands of soft blended colour | White, 30 px corners, pill buttons | Syne | #e0249a |
| 5 | Ribbon | A folded orange and magenta ribbon on electric blue | White, 18 px corners | Bricolage Grotesque | #ff6a1f |
| 6 | Zigzag | A magenta chevron folding over deep violet, near-black frame | Dark glass, blurred, 22 px corners | Sora | #ff4fe4 |
| 7 | Sunrise | Quiet: yellow fading to paper, one warm half-sun | Warm white, 12 px corners, hairline edge | Instrument Serif | #d9480f |
| 8 | Midnight | Blue, violet and orange rings rising out of a near-black frame | Near-black, 8 px corners, cyan hairline | IBM Plex Mono | #3cc8ff |
| 9 | Prism | Loud: all six colours turning slowly, full page | Frosted white glass, 26 px corners | Inter | #111114 |
| 10 | Steps | A staircase of colour climbing out of the corner | White, 10 px corners, black hairline | Sora | #ff3d6e |

All backgrounds are inline SVG and CSS gradients written for this project. No
photo, video or outside file is used. Each drifts very slowly (Prism turns).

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
