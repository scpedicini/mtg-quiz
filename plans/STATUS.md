# MTG Quiz status · 2026-12-13

This release moves MTG Quiz to TypeScript and Vite and adds a touch layout, saved rankings and an animated rank reveal.

## Current build

- **Reveal.** The desktop card fades at a fixed size. On phones the full card is opaque behind the fading clue during the pullback. Repeated **Next Card** and **Give Up** actions no longer show an oversized second border. The earlier Classic Sixth Edition alignment report is closed.
- **Score.** The eighth answer reveals the rank and its description over the game. **Play Again** resets the tally and deals a new card. **Play Forever** keeps the tally and updates the accuracy panel without another interruption. Closing the result leaves the answer visible. Scores persist in this browser until reset, with session play when storage is blocked.
- **Loading.** One clue loads ahead during a round. Changing editions cancels it. A failed preload retries on demand.
- **Layout.** The desktop picker matches the card width. The phone picker indicates when more group chips are available and positions the selection below the sticky heading. Short desktop windows leave room for suggestions at 1366 × 600. The banner reserves room for the title at enlarged text sizes.
- **Previews.** The site has SVG, ICO, Android and Apple icons, a theme colour, canonical URL and separate Open Graph and X preview images. The original title typeface remains in use.

## Verification

The full run before the rank reveal passed 667 browser tests across Chromium, Firefox and WebKit, with 317 configuration-specific skips. The rank update has 60 passing unit tests and focused browser checks for the eighth answer, both play modes, dismissal, rotation, saved scores and accessibility. All 185 editions validated, including 137 playable packs. Real-phone checks were waived for this release. [The checklist](../tests/MANUAL_CHECKS.md) remains available for future device testing.

## Production rollout

Follow [the deployment guide](../docs/DEPLOYMENT.md) to promote the tested game to `prod`. The deployment job verifies the live release and cache headers. Tests run locally.

The release tests cover rollback, incorrect stamps, duplicate releases and loading assets from the previous release.

## History

The [modernization plan](MODERNIZATION_PLAN.md) records the design history. [Deferred edge cases](DEFERRED_EDGE_CASES.md) covers remaining low-impact tradeoffs. Online high scores, offline mode, difficulty levels, daily challenges and result sharing remain outside this release.

## Development

Use `pnpm install` and `pnpm dev` on port 8266. Before committing, run `pnpm test:run`, `pnpm e2e` with port 8267 free, `pnpm check`, and `pnpm build`. Check phone portrait and landscape, tablet, intermediate desktop widths and short windows. Keep desktop rows aligned with the card and the phone keyboard anchored at the bottom.
