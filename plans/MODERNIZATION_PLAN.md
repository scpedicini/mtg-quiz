# MTG Guesser: Modernization and Polish Plan

Approved 2026-12-10. Updated 2026-12-12 on `improvements`. See [the handoff](STATUS.md) for current work and [deployment](../docs/DEPLOYMENT.md) for the release process.

This plan covers four things: moving to a modern toolchain (pnpm, Vite, TypeScript, Vitest, Biome, Playwright), rebuilding the phone layout so the card gets much more room, MTG-style visual polish (edition picker, CSS spinner, header), and a set of real bugs found while reading the code. It follows the knowledge base, mainly:

- `docs/ui-ux-standards-and-practices.md` and `docs/ui-ux-verification-checklist.md`
- `docs/on-screen-keyboard-for-touch.md`, `docs/mobile_viewport.md`, `docs/mobile-horizontal-overflow.md`, `docs/overscrolling-info.md`
- `docs/web-font-swap-fout-prevention.md`, `docs/optimizing_vite_projects.md`, `docs/using_biome_2.md`
- the Biome + vanilla HTML5 project template, `PLAYWRIGHT_BROWSER_TESTING.md`, `using_favicons.md`, `opengraph_info.md`, `CACHING_AND_DEPLOYMENT_REFERENCE.md`, `GITHUB_ACTIONS.md`

---

## 1. What exists today (measured, not assumed)

Measured with Playwright Chromium at Pixel 8 size (412 × 915 CSS px, DPR 2.625, touch) and 1920 × 1080 against the current working tree.

| Observation | Pixel 8, 412 × 915 | Pixel 8 with browser chrome, 412 × 800 | Desktop |
|---|---|---|---|
| Header banner height | 126 px | 126 px | 315 px |
| Title font size | 32 px | 32 px | 96 px |
| Card frame | **223 × 310 px** (capped) | **223 × 270 px** (squeezed) | **223 × 310 px** (capped) |
| Gap under keyboard | **66 px** | **38 px** | n/a |
| Document height | 2180 px (page scrolls; info cards sit below) | | 1578 px |

(The 412 × 800 column was measured by the Codex review.)

Code and asset findings:

- **Card never scales.** `.card-frame { width: 223px; height: 310px }`. On a 412 px phone the card uses 54% of the width; on a 4K monitor it is a postage stamp.
- **Answer is shown twice.** After a round the name is written into the input *and* in a status line ("Answer: Rootbreaker Wurm"), which costs a 34 px row.
- **The input is tappable on touch.** It is `readonly` + `inputmode="none"`, but it still takes focus, shows a focus ring and invites tapping, which does nothing useful.
- **Spinner wobbles.** `assets/spinner-main.png` is a 99 × 99 PNG of five mana-colored dots arranged as a pentagon. A pentagon's centroid is not the center of its bounding box, so rotating the image about its center makes the ring orbit off-axis.
- **Edition `<select>` is unstyled** (native control, 137 selectable editions, alphabetical, no grouping or set symbols). On Android, the open list is a system sheet that CSS can't style.
- **Gatherer fallback is dead.** `gatherer.wizards.com/Handlers/Image.ashx?multiverseid=…` now returns `308 → /assets/card_back.webp` (checked 2026-12-10). Any card whose Scryfall lookup fails silently shows a card back.
- **Every round makes an extra API round trip.** `ShowNewCard` calls `api.scryfall.com/cards/{id}` only to learn the image URLs. The image CDN (`cards.scryfall.io/art_crop/front/4/0/{id}.jpg`) answers directly (200, image/jpeg, checked 2026-12-10).
- **Blank card frames are low resolution.** The `assets/*Card*.png` frames are 223–265 px wide. Once the card is scaled up they'll look blurry, so they need replacing (see 4.4).
- **Fonts:** the title font (`satans.ttf`, 48 KB TTF) uses `font-display: optional`. The KB doc says that drops the font for the whole first visit in Firefox and Safari. Roboto loads from Google Fonts (third-party CDN).
- **Assets are heavy:** `banner-image.jpg` is 1920 × 1080 / 754 KB; `bluebg-portrait.jpg` 225 KB; jQuery, Bootstrap and typeahead.js ship unminified-by-us vendor copies.
- **Data:** 185 card-pack JSON files plus `rankings.json` (5.3 MB total), most with UTF-8 BOMs (two without). `js/editions.js` is a hand-maintained global array with 174 entries. 137 of them are playable after the runtime filter (`Disabled`, `isMissingScryfallIds`, `main.js:149`). Eleven pack files aren't in the manifest. Some excluded packs have no UUIDs or no cards (`Battle Royale Box Set`, `Mystery Booster`).
- **Card-name edge cases that any matcher must handle:** `_____` (Unhinged, `cards/Unhinged.json:12`); a 141-character name (`Our Market Research Shows That Players Like Really Long Card Names…`); DFC face names that also exist as standalone cards in the same pack (`Brisela, Voice of Nightmares` in Eldritch Moon). With today's keyboard, every character of every playable name can be typed.
- **No favicon, no Open Graph tags, no `<meta name="description">`.**
- **Existing tests:** 3 Playwright specs (`tests/*.spec.js`) over 33 projects (3 engines × 11 sizes) served by a Python server. No unit tests. No linter or formatter.

### Bugs found while reading `js/main.js`

| # | Bug | Effect |
|---|---|---|
| B1 | `LoadEdition` has no request token | Can't be triggered from the UI today, because the selector is disabled during loads (`main.js:350`). It becomes reachable as soon as loads can be retried or a new picker allows switching, so the rewrite needs tokens from the start. |
| B2 | `LoadEdition` has no error handling | A failed or non-OK fetch leaves the game stuck in `STATE_LOADINGEDITION` with the spinner forever. |
| B3 | Scryfall `fetch` and image loads have no timeout | A hung request leaves the spinner up indefinitely. |
| B4 | Dead Gatherer fallback (above) | Shows a card back instead of an error. |
| B5 | Answer check is an exact upper-case compare | `Æther`/`Aether`, `Lim-Dûl`, curly vs straight apostrophes, and split/DFC names (`Fire // Ice`) can't be typed reliably. The keyboard's symbol layer (`ûáâéàöúí®`) is a workaround for this. |
| B6 | Card link is a click handler on `<canvas>` calling `open(uri)` | Not keyboard or screen-reader reachable; no `noopener`. |
| B7 | Timer runs through `visibilitychange` | Switching apps mid-round loses the round on return. |
| B8 | Progress bar animates `width` every 50 ms | Layout work every tick; the KB says to animate `transform`. |
| B9 | Rankings rely on `rankings.json` order (`find(r => acc >= r.MinScore)`) | Fragile; reordering the file breaks ranks. |
| B10 | Stats are lost on reload | Accuracy and rank reset every visit. |

---

## 2. Target stack

| Concern | Choice | Notes |
|---|---|---|
| Package manager | **pnpm** (10.x via `packageManager` field) | Replaces npm; `pnpm-lock.yaml` replaces `package-lock.json`. |
| Build/dev | **Vite 8** | Replaces Gulp. Hashed assets, CSS/JS minification, dev server with HMR. |
| Language | **TypeScript (strict)** | Replaces JSDoc typing in `js/types.js`. JSDoc comments stay on exported functions (project rule). |
| Unit tests | **Vitest** with `happy-dom` for DOM-level units | New. |
| E2E | **Playwright, pinned exactly to 1.61.1** | 1.62+ breaks WebKit on macOS 14 (`PushAPIEnabled`, KB `PLAYWRIGHT_BROWSER_TESTING.md`). Pin exactly so Dependabot can't bump it. |
| Lint/format | **Biome 2** (exact pin) | `biome.json` with `recommended: true`; `biome check --write` script. |
| UI framework | **None (vanilla TS modules)** | One screen, ~10 widgets, state machine already explicit. React adds a runtime and effect pitfalls for no gain here. |
| CSS | **Plain modern CSS** (custom properties, `@layer`, nesting, container queries) | Bootstrap 4 is removed. Tailwind isn't needed for a bespoke-themed single screen (decided, Q2). |
| Dropped | jQuery 3.5.1, Bootstrap 4 (CSS + JS bundle), typeahead.js/Bloodhound, Gulp + plugins, axios (unused in app), `tests/serve.py` | All replaced below. |

The project instructions file and `README.md` are rewritten for the new commands, following the knowledge base's Biome + vanilla HTML5 template, without the Tailwind line.

### Scripts

```
pnpm dev          # vite dev server (port 8080)
pnpm build        # tsc --noEmit && vite build → dist/
pnpm preview      # vite preview (port 4173), used by Playwright
pnpm test         # vitest (watch)
pnpm test:run     # vitest run
pnpm e2e          # playwright test (builds + previews first)
pnpm check        # biome check --write
pnpm typecheck    # tsc --noEmit
pnpm data:update  # regenerate card/edition data from Scryfall (manual, see 3.3)
pnpm data:verify  # validate every card JSON (replaces scripts/verify-card-ids.js)
```

---

## 3. Architecture

### 3.1 Source layout

```
index.html                 # static shell; stylesheet <link>s and font preloads in <head>
public/                    # copied as-is: favicon set, og image, robots.txt
src/
  main.ts                  # bootstrap: wire modules, start
  game/state.ts            # pure state machine (states, transitions, guards); no DOM
  game/round.ts            # card picking without repeats, timer model (pause/resume)
  game/match.ts            # name normalization + answer check + suggestion ranking
  game/stats.ts            # accuracy, ranking lookup (sorted by MinScore), localStorage
  data/editions.ts         # typed edition manifest + lazy pack loader (import.meta.glob)
  data/cards/*.json        # card packs (BOM stripped, minified by Vite)
  data/editions.json       # generated manifest (code, name, released, type, icon, blank, offsets, count)
  render/card-stage.ts     # layered frame/art/full-card images, geometry, reveal transitions
  ui/answer-field.ts       # the input/display field and its states
  ui/guess-keyboard.ts     # on-screen keyboard (port of js/guess-keyboard.js)
  ui/suggestions.ts        # suggestion strip (replaces typeahead.js)
  ui/edition-picker.ts     # MTG-styled picker (dialog/listbox)
  ui/spinner.ts            # CSS mana-orb spinner markup
  ui/timer-bar.ts          # transform-based timer bar
  ui/layout.ts             # touch-layout detection (media queries + pointerType)
  styles/{tokens,base,layout,components,keyboard,picker}.css
  types.ts                 # Card, CardPack, Edition, Ranking, GameState
scripts/
  update-data.ts           # Scryfall sets + card image URIs → data/ (run manually)
  verify-data.ts           # schema + integrity checks
tests/
  unit/*.test.ts           # Vitest
  e2e/*.spec.ts            # Playwright
  e2e/support/{test,fixtures}.ts
```

### 3.2 Behavior of the core modules

- **State machine (`game/state.ts`)**: same states as today (`LoadingEdition`, `Ready`, `LoadingCard`, `Guessing`, `Revealed`, `CardError`) plus `EditionError`. Every async step carries a **request token** (edition load counter, round counter); results whose token is stale are discarded (fixes B1). Every await has a timeout and an error transition (fixes B2, B3).
- **Answer matching (`game/match.ts`)**: normalize both sides:
  - NFKD and strip combining marks; `Æ/æ → AE`;
  - unify apostrophes, quotes and dashes; drop punctuation; collapse whitespace; case-fold.
  - **If normalizing leaves nothing** (`_____`), compare the raw text instead. An empty guess never matches.
  - **Aliases are explicit, chosen by card layout** (layout data comes from the data-update step):
    - split, fuse and aftermath cards: the full `A // B` name or either half;
    - double-faced cards: the front face name only. Otherwise a back face like `Brisela, Voice of Nightmares` would also match an unrelated standalone card.
  - Suggestions rank prefix-of-name, then prefix-of-word, then substring; at most 8, starting at 2 typed characters (today: 3).
  - **Keyboard character set comes from the data.** A unit test asserts that every playable name can be typed with the keys provided. The second layer becomes digits plus the few symbols still needed after normalization (at least `_`), not the current accent list. Fixes B5.
- **Card images**: card JSON stores the Scryfall `art_crop` and `large` URIs and the chosen face, captured by `pnpm data:update` (3.3). A round then needs no API call, and builds stay offline.
  - The Gatherer fallback is removed. If the *clue* image fails, the round goes to `CardError` with a retry (fixes B4).
  - If the *reveal* image fails, the answer, score and Next Card stay available, as they do today (`main.js:498`).
  - The reveal uses `large` (672 × 936) instead of `normal` (488 × 680), because the card is now drawn much bigger on 2.6–3x screens.
  - The controller preloads one clue during a round and cancels it if the edition changes.
- **Card stage (`render/card-stage.ts`) replaces the canvas.** Layered `<img>` elements inside one fixed-size stage box:
  - the blank frame (desktop and tablet only);
  - the clue art (Scryfall `art_crop`);
  - the full card (Scryfall `large`);
  - the spinner.

  The canvas was needed to composite art into a blank frame. With separate art-crop and full-card images, CSS can do that, and it brings three benefits:
  - the browser handles device-pixel-ratio sharpness itself;
  - resizing or rotating needs no redraw;
  - the reveal (4.7) can be animated with `transform` and `opacity` on the compositor.

  One coordinate system, as Codex recommended:
  - Offsets stay in **logical frame coordinates** (inclusive pixels, as today) and become percentages of the frame (`left/top/width/height` in %). This is the art window.
  - One function computes the contained card rectangle for the stage. The art window, the spinner and the reveal transform all derive from it.
  - Size mismatches like Kaladesh (declared 223 × 310, PNG is 223 × 311) use the decoded image size; a data check warns about them.
  - Rotation keeps the round's state, because the images stay loaded and only CSS changes.
- **Timer (`game/round.ts` + `ui/timer-bar.ts`)**: a model holding `remainingMs` driven by `requestAnimationFrame`, paused on `visibilitychange` hidden and resumed on visible (fixes B7). The bar is drawn with `transform: scaleX()` (fixes B8). Uses `performance.now()`, so Vitest fake timers and Playwright's `page.clock` can drive it.
- **Stats (`game/stats.ts`)**: rankings sorted by `MinScore` at load (fixes B9). The totals persist in `localStorage` where available.
- **Card link**: after reveal, a real `<a href target="_blank" rel="noopener">View on Scryfall</a>` overlay/button replaces the canvas click (fixes B6).

### 3.3 Data pipeline

- **Phase 2 first does a mechanical migration, with no network.** It generates `src/data/editions.json` from the current `js/editions.js` (all 174 entries, keeping the `Disabled`/`isMissingScryfallIds` flags), strips BOMs and copies the packs. Tests then assert the playable set is exactly the current 137 editions, with unchanged per-pack card counts, *before* any data source changes. The 11 packs not in the manifest stay excluded, with a recorded reason.
- `scripts/update-data.ts` (manual, `pnpm data:update`, never part of `build`):
  - Looks up the playable printing UUIDs through Scryfall's batch endpoint `/cards/collection`: 75 per request, 397 requests, one every 550 ms (the endpoint allows 2 per second), with `Retry-After`-aware backoff and an on-disk cache. *Changed during Phase 2:* the planned bulk snapshot (`default_cards`) is about 500 MB, which is too large to parse comfortably in Node, so the batch endpoint replaced it. Also fetches `/sets`. Sends `User-Agent` and `Accept` headers as Scryfall requires.
  - Keeps the image URIs Scryfall returns (never hand-built ones) and the face it chose (top-level `image_uris`, else `card_faces[0]`, as `main.js:580` does now). Also keeps `layout` and face names for aliasing.
  - Writes to a temp directory. Reports missing images or IDs. Replaces the generated files **only if validation passes**.
  - Adds `released_at`, `set_type` and the set icon to the manifest; icons are bundled into one SVG sprite.
- `scripts/verify-data.ts` and a Vitest suite check **playable** packs: valid JSON, UUID `ScryfallId`, unique names, offsets inside the frame, URIs on `cards.scryfall.io`, every name typeable. Excluded packs only need to parse. `rankings.json` has its own schema check.
- Packs load through `import.meta.glob('./cards/*.json', { import: 'default' })`. Each becomes its own hashed, minified chunk, and only the chosen edition downloads.

---

## 4. UI/UX changes

### 4.1 Phone layout (the main request)

Goal: on a Pixel 8 the whole game fits one screen with no dead space, and the card's area grows by about 50% or more.

Layout on touch devices: one `100dvh` grid, no page scroll during play (`html { overflow: hidden; overscroll-behavior: none }` while in the game, per `overscrolling-info.md`):

```
┌──────────────────────────────┐  env(safe-area-inset-top)
│   NAME THAT CARD!  (≈42px)   │  header: banner cropped to ~64px tall
├──────────────────────────────┤
│ [◈ Ninth Edition ▾]  7/10 ☆  │  edition picker + compact score (40px)
├──────────────────────────────┤
│                              │
│        ┌──────────┐          │
│        │  CARD    │          │  minmax(0,1fr): card fills all remaining
│        │ (fluid)  │          │  height, keeps its aspect ratio
│        └──────────┘          │
│  ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬ timer     │  6px bar (transform-scaled)
├──────────────────────────────┤
│ [ Rootbreaker W|      ] [Give Up] │  answer field + action (48px)
├──────────────────────────────┤
│ Rootbreaker Wurm · Root Maze │  suggestion strip (own row, fixed 44px)
│ Q W E R T Y U I O P          │
│  A S D F G H J K L           │  keys 44–48px tall
│ 123 Z X C V B N M ⌫          │
│      ␣ space                 │
└──────────────────────────────┘  max(--kb-clearance, safe-area inset)
```

Specifics:

1. **Remove the dead space under the keyboard.** The keyboard is the last row of the `100dvh` grid, and its background runs to the very bottom of the viewport. Bottom clearance is applied **once**, as padding under the last row of keys: `max(var(--kb-clearance), env(safe-area-inset-bottom))`.
   - `--kb-clearance` starts at 12 px. The KB recommends 30 px, but that is for pages without a safe-area inset, and the page already sets `viewport-fit=cover`.
   - The layout is fluid (`dvh`, safe-area insets, `clamp()`), so no single device sets it. The automated matrix checks clearance, card size, overflow and shift at every size; a real phone is a final sanity check at sign-off, not a gate.
   - The current `clamp(…100svh − …)` height formula and the separate status row go away.
   - **Fallback for short screens:** if the minimum heights don't fit (a phone on its side, 320 × 480, 200% text), the content row above the keyboard scrolls instead of being cut off. `overflow: hidden` on the root never hides controls. The fan-content notice moves into the info panel (item 8).
2. **Header**: the title grows about 30%, from 32 to roughly 42 px (`clamp()`). The banner drops from 126 px to about title + 2 × 10 px padding (≈ 64 px), and `background-position: center 30%` crops off the bottom of the image. On desktop the header shrinks too (315 → ~160 px).
3. **Card grows to fill the free row.** `.card-frame` becomes `height: 100%; aspect-ratio: <frame w/h>; max-width: 100%`, so whichever dimension is tighter wins. Targets are measured on the **painted card rectangle** (excluding letterboxing), not on its container:

   | Viewport | Today | Target (minimum) |
   |---|---|---|
   | 412 × 915 | 223 × 310 | **≥ 335 × 465** (+50% each side) |
   | 412 × 800 | 223 × 270 | **≥ 280 × 390** (+44% height; revised in Phase 3, see below) |
   | 393 × 852 (iPhone) | 223 × 310 | ≥ 310 × 430 |

   If the 412 × 800 target isn't met, the extra room comes from the other rows (header, edition row, field row), not from making keys smaller than 44 px.

   *Phase 3 measurement:* with every row at its minimum (42 px title, 36 px edition row, 44 px field, 44 px suggestion strip, four 44 px key rows, 12 px clearance) the revealed card at 412 × 800 is 283 × 393. 405 px would need a row below 44 px, so the target is ≥ 280 × 390. The art shown while guessing is 384 px wide there.

   **Art-first while guessing (phones, decided 2026-12-10).** During the round, phones show only the artwork, in a card-style window that fills the stage width. The full card appears on reveal (4.7). Today the art window is about 169 × 135 px. Targets for the painted art:

   | Viewport | Art today | Art target (minimum) |
   |---|---|---|
   | 412 × 915 and 412 × 800 | ~169 × 135 | **≥ 360 px wide** (≈ 2.1× wider, ≈ 4.5× the area) |
   | 393 × 852 | ~169 × 135 | ≥ 345 px wide |

   The full-card targets above still apply to the revealed card. Phone landscape uses art-first too, with the art in the left column.
4. **Answer in the field, no status line.** The field is the only place the answer appears:
   - Correct: the field turns green with a ✓ and shows the card name.
   - Gave up or timed out: the field shows the correct name in a "revealed" style (red border, ✗ icon).
   - Long names (up to 141 characters): the field's font steps down to a minimum, then the text wraps to two lines *inside a field whose height is reserved*, so nothing shifts. The revealed card image also shows the full name.
   - A visually hidden `role="status"` live region still announces "Correct: X" or "Answer: X" for screen readers.
   - The hints ("Suggestions appear after 3 letters", "Press Tab to complete a name") move into the placeholder on desktop. On touch they're dropped, since the suggestion strip explains itself.
5. **The field isn't interactive on touch.** In touch mode it is a **labelled read-only display**, not a focusable input:
   - `role="textbox" aria-readonly="true"`, with the label "Card name", no `tabindex`, no focus ring, and a CSS caret at the end of the text while guessing.
   - The game **never calls `focus()` on it in touch mode**. Today it does so at round start (`main.js:228`) and on every key press (`guess-keyboard.js:99`); both calls go away in touch mode.
   - On-screen keys always edit at the end of the text.
   - **Hardware keys:** while a guess is active, a `keydown` listener on `document` handles letters, digits, Backspace and Enter.
     - It ignores events with Ctrl, Meta or Alt held, IME composition, and events whose target is a button, the picker or an open dialog.
     - The first hardware key switches to desktop mode: the real `<input>` replaces the display, takes focus, and the **first character is inserted exactly once**.
   - **Way back to touch mode:** a finger tap (`pointerType` touch or pen) on the field area or the action button brings the touch display and keyboard back. That's why the display can't have `pointer-events: none`: a tap does nothing except switch modes.
   - On desktop the field stays a normal text input, with caret, selection, paste and Tab completion.
6. **Suggestions get their own strip directly above the keyboard**, like Gboard's suggestion bar:
   - The strip isn't part of the keyboard's event handling, so it can scroll sideways with a swipe (`touch-action: pan-x`). The keys keep `touch-action: none`.
   - It is always reserved at 44 px high (chips are 44 px tap targets), so showing or hiding suggestions moves nothing. It replaces the current 34 px status row; the height gained in this layout comes from items 1–3, not from this strip.
   - Tapping a chip fills the field and checks the answer. Chips clear on reveal.
   - The 141-character name is truncated with an ellipsis in its chip.
7. **Keyboard**: keep per-pointer `pointerdown` typing, `touch-action: none`, Backspace repeat and the no-pointer `click` path (all already per the KB doc). Changes:
   - The second layer becomes digits plus the symbols that are still needed (3.2), so every name stays typeable.
   - Keys are restyled in the MTG theme.
   - Key height is `clamp(44px, 5.5dvh, 50px)` portrait and `clamp(30px, 10dvh, 44px)` on short landscape screens.
8. **Info content moves off the play screen.** On touch, About, Accuracy, Instructions, "Explore More" and the fan-content notice move into an **ⓘ panel** (a `<dialog>`). The live score sits in the edition row. Desktop keeps them below the game.
9. **Landscape phone**: card on the left, field + keyboard on the right (existing two-column idea, rebuilt on the new grid).

### 4.2 Desktop and tablet

- The card scales with the viewport: `height: clamp(310px, 55dvh, 720px)` with aspect ratio; ≥ 1024 px wide uses a two-column layout (card left; edition, field, action, score right) so the card can use the height.
- 4K: content `max-width` keeps line lengths sane; the card caps at ~720 px tall.
- iPad portrait/landscape get the touch layout with the bigger card (they currently get the same 223 px card).

### 4.3 Edition picker, MTG style

CSS can style the closed `<select>`, but not its open list: Android shows a system sheet, and `appearance: base-select` only works in Chromium. Codex suggested theming only the closed control and keeping the native list. That's cheaper, but the list you complained about would stay unthemed, so this plan builds a custom picker (Q8 asks you to choose).

**Timer rule:** opening the picker or the ⓘ panel during a round **pauses the timer**. Closing it resumes. Choosing a different edition abandons the round without scoring it.

The custom picker:

- **Trigger**: a button styled like a card's type line (bevelled dark frame, gold edge, Beleren-like serif), showing the set symbol + edition name + chevron.
- **Popup**: a `<dialog>` (bottom sheet on phones, anchored popover on desktop) holding an ARIA `listbox`:
  - editions grouped by era or set type (Core / Expansion / Masters / Commander / Other) with release year, using the generated manifest;
  - each row: set symbol SVG, name, year;
  - a filter box on desktop (hardware keyboard); on touch, no text box (the system keyboard would pop up), use a "jump to group" chip row instead;
  - full keyboard support (arrows, Home/End, type-ahead letter jump, Enter, Escape), focus returns to the trigger, current edition scrolled into view and marked `aria-selected`.
- "Random edition" entry at the top (the game picks one at random today).
- Set icons: fetched from Scryfall `/sets` `icon_svg_uri` at data-update time and bundled into one SVG sprite (no runtime requests).

### 4.4 Visual theme

- **Palette and surfaces** in CSS custom properties: parchment/dark-wood panel instead of the flat Bootstrap gray jumbotron; gold accent for focus and action; mana colors (W `#f8e7b9`, U `#0e68ab`, B `#150b00`, R `#d3202a`, G `#00733e`) reused by spinner and timer.
- **Buttons**: themed primary action ("Play / Give Up / Next Card") with `:active` pressed state; no hover-only effects.
- **Timer bar**: thin bar under the card, color shifts green → amber → red (`bg-danger` threshold kept at 30%), plus a gentle pulse in the last 3 s.
- **High-res card frames**: replace the 223–265 px blank PNGs with frames drawn at ≥ 3× (or SVG). The current openings/offsets (`blankOpenings`, pack `OffsetX1…`) are rescaled in the manifest. Without this, the bigger card shows a blurry frame.
- **Fonts**:
  - Preload the original self-hosted title font. Hold the text until fonts load or the three-second deadline expires.
  - Body: drop Google-hosted Roboto. Use a self-hosted serif for the MTG feel (e.g. a Fontsource package such as *Cinzel* for headings / *Crimson Pro* for text, with hand-written `@font-face`, not Fontsource's CSS) **or** the system UI stack. Recommend the self-hosted pair.
- **Images**: banner and background re-encoded to AVIF/WebP at 2–3 widths via `vite-imagetools` (`<picture>`/`image-set()`), cropping the banner to a wide strip. Target: banner ≤ 120 KB on phones.
- **Phase 5 extras:** a favicon set (SVG + ICO + 192 PNG + apple-touch) per `using_favicons.md`; Open Graph/Twitter tags with a 1200 × 630 share image per `opengraph_info.md`; `<meta name="description">` and `theme-color`.

### 4.5 CSS spinner

Replace the PNG with five DOM dots, so the ring rotates about its true center:

```html
<div class="mana-spinner" role="img" aria-label="Loading card">
  <span style="--i:0;--c:var(--mana-w)"></span> … (W U B R G)
</div>
```

```css
.mana-spinner {
  --size: 96px;                      /* set from the art window by JS */
  --dot: calc(var(--size) * 0.22);
  --radius: calc((var(--size) - var(--dot)) / 2);   /* ring radius in px, not % of the dot */
  position: relative; width: var(--size); height: var(--size);
  animation: spin 1.4s linear infinite;
}
.mana-spinner > span {
  position: absolute; left: 50%; top: 50%;
  width: var(--dot); height: var(--dot); margin: calc(var(--dot) / -2);   /* dot centered on ring center */
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #fff8, transparent 60%), var(--c);
  transform: rotate(calc(var(--i) * 72deg)) translateY(calc(-1 * var(--radius)));
}
@keyframes spin { to { transform: rotate(1turn); } }
```

- All dots are first centered on the ring's center, then each is rotated by `i × 72°` and pushed out by the same **absolute** radius. So all five sit on one circle around the container's exact center. Order follows the mana wheel (W, U, B, R, G). At `--size: 96px` the dots are 21 px wide on a 37.4 px radius, so adjacent centers are 44 px apart and the dots don't overlap.
- Only `transform` animates (compositor only, no layout work).
- `--size` and the position come from the same fitted art-window rectangle as the card stage (3.2).
- **Test** (Codex pointed out that checking the wrapper's bounding box would pass even if the dots wobbled):
  - At several animation times, read the five dots' centers.
  - Assert they all sit at the same distance from the ring's center (±0.5 px), that neighbors are 72° apart and don't overlap, and that the ring's center stays fixed and inside the frame's white art opening.
  - The existing pixel check in `tests/quiz.js:53` is ported.

### 4.6 Layout-shift and stability rules

- All boxes reserved at final size before data arrives: card frame (aspect ratio known from manifest), picker trigger (fixed width), action button (`min-width` for "Next Card"), suggestion strip (fixed height), answer field.
- State changes swap content inside fixed boxes; nothing is inserted above existing content.
- `scrollbar-gutter: stable` on desktop.
- Stylesheets linked in `<head>` (not imported from JS), so the Vite dev server doesn't flash unstyled content.

### 4.7 Reveal transitions (decided 2026-12-10)

The game uses two presentations, picked by layout mode: **phone** means `(max-width: 767px)` or a short landscape screen (`max-height: 600px`); tablets and desktop use the framed look.

**Phone: art-first, then the card pulls back.**
- *While guessing:* the stage holds the full card, positioned at its contained rectangle, but transformed: `translate(...) scale(s)` puts the card's art window centered in the stage at the target width.
  - `clip-path: inset(...)` (with rounded corners) clips the card to just that art window.
  - A thin MTG-style bevelled border around the window is drawn in CSS.
  - Only the `art_crop` layer is visible.
- Once the full card decodes, the zoom and crop open together over 650 ms. The clue fades out over the first 220 ms. The full card is opaque from the first frame and the blank frame and art outline are hidden.
- *Where the art sits in the full card:* each edition's existing offsets (as percentages) approximate where the art sits in its frame era, because the blank frames copy those eras. Phase 4 checks this with a screenshot sheet of one reveal end frame per edition. Editions whose real frame doesn't match get a per-edition `revealArtWindow` override in the manifest.
- *Edge cases:*
  - **Next Card** during the animation finishes it at once, then starts the next round.
  - If the reveal image fails, the art-first view stays and the answer is in the field.
  - Rotating mid-animation finishes it, then recomputes the geometry.

**Desktop and tablet: framed card, fade-in reveal.**
- While guessing: a high-res blank frame with the art in its window, as today but much bigger (4.2).
- The full card fades in over 350 ms at exactly the same size as the blank frame. The blank stays opaque underneath until the fade ends.

**Both:**
- Only `transform`, `opacity` and `clip-path` change, on a stage box of fixed size, so nothing else moves (no layout shift).
- The stage's accessible name changes from "Mystery card artwork" to "Revealed card: <name>".

---

### 4.8 Phase 4 as built (2026-12-10)

Where the build departs from 4.3–4.5:

- **Frames** are SVGs drawn to the measured geometry of the four old PNGs (same sizes, same openings), so they're sharp at any size. The opening is dark (a light one read as an odd beige box before the art arrived); the old PNGs are in `unused/legacy-vendor/frames/`.
- **Set symbols** are separate hashed files, drawn as CSS masks in the text colour, instead of one sprite. They load only when the picker first opens (the trigger loads just the current one).
- **Picker** groups (Q3): Expansions, Core Sets, Masters Sets, Commander, then "Specials, Starters and Un-sets", newest first. It stays usable while an edition loads, so a slow edition can be replaced (the controller ignores the stale load). Escape clears a filter before closing.
- The title uses Satans, headings use Cinzel 700 and text uses Crimson Pro 400/600. All are self-hosted.
- **Banner**: a 4:1 strip cut from the original, as AVIF and WebP at 1280 and 1920 px wide (`image-set`). Phones get the 57 KB AVIF.
- **Timer**: green, then amber below 50%, red below 30%, and a pulse in the last 3 seconds.
- **Desktop is one column**, not the two-column split of 4.3. The split left controls stranded at the top right of a huge card at 950–1050 px. Toolbar, card, timer and guess row now stack with a 12 px rhythm, every row exactly the card's width (left and right edges line up), and the column's width follows the window height so the whole game fits without scrolling. The art-first zoom is touch-only.
- **Action button** is flat red (`#a5302a`), not a bronze gradient. **Score** reads "3 of 5 correct" (a bare "0 / 0" looked like a division); the edition trigger keeps room for its name next to it.
- **Placeholders** are short ("Press Play", "Name this card") so they fit the narrowest field; the Tab hint moved to the instructions.
- **Short windows** (a 1366 × 768 laptop) shrink the banner, padding and gaps with the window height before the card, so the suggestion strip stays on screen. When the toolbar is under 310 px wide (small phones, short laptop windows) the word "correct" is read out but not shown.
- **Timer pulse** brightens rather than dims, so the bar keeps 3:1 contrast against its track. **Spinner dots** keep their mana colours in forced-colours mode (the opening is dark in every theme).
- **Spinner**: five orbs in saturated mana colours (the black one with a light rim), centred on the frame's opening, and also shown while an edition loads (centred in the empty card on the first visit).
- **Page colour** is the original game's slate blue (a CSS radial gradient, no image), with navy surfaces. A near-black page swallowed black-bordered cards.
- **No toolbar score**: the edition button spans the card's width; the tally ("3 of 5 correct") is in the accuracy panel's header from the first answer.
- **Desktop suggestion strip** floats under the field instead of reserving an empty row; the info panels start one strip's height below the field. Row gaps grow to 20 px on tall windows.
- **The action button keeps its next label** ("Play", "Give Up") while disabled during loads, instead of switching to "Wait...".
- **Fonts**: text is held back until its fonts load (an inline script at the top of `<body>`, 3 s deadline); a font that misses the deadline is committed to its fallback for that page view. `font-display: optional` alone let Firefox and Safari alternate fonts between visits.
- **Card shadows removed**: the stage clips them, which drew square corners behind the rounded card. Interrupted reveals finish before a new clue is shown.

## 5. Accessibility

- Real `<button>`s and labels throughout. Picker is a `dialog` + `listbox` with focus trap and return.
- Live region announces round start ("New card. 12 seconds."), result, and edition change.
- Timer: `role="progressbar"` with `aria-valuenow` updated at 1 s granularity (not every frame).
- Visible `:focus-visible` rings in the gold accent; checked in forced-colors mode.
- No `prefers-reduced-motion` variant: the owner's rule is that motion stays the same for everyone, since a reduced variant spoils the look of the site.
- Target sizes ≥ 44 × 44 px except keyboard letters (≥ 24 px wide, ≥ 44 px tall, WCAG 2.5.8).
- Text scales with `rem`; checked at 200%.

---

## 6. Testing

### 6.1 Unit (Vitest)

| Area | Cases |
|---|---|
| `match.ts` | diacritics (`Lim-Dûl's Vault`), `Æther`, curly/straight apostrophes, hyphens, split names (either half), DFC front-face only (`Brisela` case), `_____` raw fallback, empty guess never matches, extra spaces, case; suggestion ranking and limit; **every playable name is typeable with the keyboard's keys and normalizes to a nonempty answer** |
| `state.ts` | every legal transition; illegal ones are no-ops; stale tokens ignored |
| `round.ts` | no repeats until the pack is exhausted, then reset; timer expiry, pause/resume on visibility (fake timers) |
| `stats.ts` | accuracy rounding, rank lookup independent of JSON order, localStorage persistence/reset, corrupt storage |
| `guess-keyboard.ts` (happy-dom) | edit at end, backspace repeat stops on pointerup/blur, digits layer toggle keeps focus, no-pointer click path, disabled state |
| `card-stage.ts` | contained card rectangle and art-window percentages (inclusive offsets); art-first scale/translate for the phone reveal (4.7); real-image-size fallback (Kaladesh 223 × 311); geometry recomputed on resize without changing round state |
| `editions.ts` | the playable set is exactly the 137 current editions; per-pack card counts unchanged by migration; the 11 unlisted packs are excluded |
| `edition-picker.ts` (happy-dom) | grouping, keyboard navigation, type-ahead jump, selection event |
| Data | **playable** packs validate (schema, UUIDs, unique names, offsets in bounds, URIs); excluded packs only parse; `rankings.json` schema |
| Loader | stale edition/card completions (old token) are discarded at the loader boundary |

### 6.2 End-to-end (Playwright, TypeScript)

Port the three existing specs first, rewriting their fixtures as the loader changes:
- `tests/quiz.js:25` intercepts the raw pack JSON and the Scryfall metadata API. After Phase 2, packs are hashed chunks and there is no metadata call. The fixture then routes `cards.scryfall.io` images and filters packs through a test hook or a small test-only pack.
- Tests that inject failures on purpose are exempt from the zero-console-error rule.

Then add:

1. **Journeys** (all engines):
   - play → type the correct answer with on-screen keys (touch) or hardware keys (desktop) → correct state in the field;
   - give up → revealed state; timeout via `page.clock`; next card;
   - edition pack 500 → error and retry (B2); clue art 404 → `CardError` and retry (B4); reveal image 404 → answer and Next Card still work;
   - **startup failures**: blank frame or `rankings.json` fails → error and retry;
   - timer pauses while the picker or info panel is open, and when the page is hidden (B7).
2. **Touch field is inert**:
   - A coordinate tap on the display doesn't focus anything (`document.activeElement` is unchanged), shows no focus ring and opens nothing.
   - On-screen keys still edit it.
   - `page.keyboard` typing, sent to whatever is actually focused (body or a key button), switches to desktop mode and inserts the first character exactly once.
   - A finger tap on the field area afterwards brings touch mode back.
   - Ctrl/Meta shortcuts, and keys pressed while the picker is open, don't type.
3. **Layout targets** (painted card rectangle, 4.1 table):
   - the card meets its minimum size at 412 × 915, 412 × 800 and 393 × 852;
   - the last key row's bottom is `max(--kb-clearance, inset)` above the viewport bottom (±2 px);
   - nothing overlaps the keyboard, and the page doesn't scroll during play at normal sizes;
   - at 320 × 480, phone landscape and 200% text, every control can be reached by scrolling the content row;
   - **positions after input are unchanged** (keeps the existing `layout()` check from `tests/quiz.js`);
   - the 141-character answer fits the reserved field height when revealed.
4. **Spinner**: dot-center geometry checked over several frames (4.5).
5. **Reveal transitions** (4.7), with animations finished through `document.getAnimations()`:
   - Phone, while guessing: the painted art meets the art-first width targets (4.1) and only the art layer is visible.
   - Phone, after the reveal finishes: the full card's rectangle equals the contained card rectangle (±1 px) and `clip-path` is open.
   - Next Card during the animation works.
   - A failed reveal image keeps the art and the answer.
   - Desktop: the frame shows while guessing, and the reveal ends with the full card at full opacity.
   - No layout shift during either reveal (Chromium entries, sampled positions elsewhere).
6. **Picker**: open and close by touch, mouse and keyboard; focus returns to the trigger; Escape; choosing an edition loads it; choosing one mid-round abandons the round without scoring it.
7. **Layout shift**: Chromium `layout-shift` entries (each shift ≤ 0.001) with fonts/images delayed; Firefox/WebKit sampled positions (KB checklist code).
8. **Overflow**: `scrollWidth ≤ clientWidth` at every size, including 320 px.
9. **Accessibility**: `@axe-core/playwright` clean on ready, guessing, revealed, picker open, info dialog open.
10. **Modes**: forced colors, 200% text.
11. **Console/network**: no `pageerror`, console errors, failed requests or 4xx/5xx from our origin.

All Scryfall traffic is mocked with `page.route`.

**Matrix**: 3 engines × the KB's 6 sizes (iPhone SE, iPhone, iPad portrait and landscape, desktop, 4K), plus:
- **Pixel 8** (412 × 915 @ 2.625);
- **Pixel 8 with browser chrome** (412 × 800);
- **320 × 568**, and **320 × 480** (kept from the current config);
- **phone landscape** (852 × 393).

Journeys and layout tests run on every project. That's a change: today only the iPhone-sized projects run all three specs (`playwright.config.js:27`). The axe and display-mode tests run on one phone, one tablet and desktop per engine, to keep run time down. `webServer` is `pnpm build && pnpm preview` with `reuseExistingServer: false`. Headless only; `--mute-audio` etc. not needed (no audio).

### 6.3 Manual (any real phone, at sign-off)

Emulation can't confirm:
- the safe-area inset and edge-to-edge behaviour;
- that the system keyboard stays closed;
- fast two-thumb typing;
- picker and field behaviour with TalkBack.

A short checklist goes in `tests/MANUAL_CHECKS.md`, run once at sign-off on whatever phones are at hand. It isn't a gate for any phase: one device can't tune a fluid layout for all of them.

---

## 7. Build and deployment

Vite writes the game and hashed assets into `dist/`. The `prod` workflow uses SSH to activate a checked build atomically. It retains one generation of assets for open tabs. [Deployment instructions](../docs/DEPLOYMENT.md) cover the local tests and live checks.

---

## 8. Phases and order

Each phase ends with unit + e2e green, `pnpm check`, `pnpm build`, and a commit (you approve commits).

Each phase leaves a build that works and can be released. Nothing is half-removed between phases.

| Phase | Scope | Done when |
|---|---|---|
| 0. Baseline | Commit or stash the current WIP on `improvements` (Q7); record baseline screenshots at all sizes | Clean tree, screenshots saved |
| 1. Tooling | pnpm, Vite, strict TypeScript, Biome, Vitest and Playwright | Existing journeys pass on the Vite build, including a non-default edition |
| 2. Core refactor | Mechanical data migration (3.3) with the 137-edition and card-count checks. State machine with tokens and timeouts, matcher, round/timer, glob-loaded packs. **Remove jQuery, typeahead *and Bootstrap's JS together*** (Bootstrap's JS needs jQuery); Bootstrap CSS stays until Phase 3. New suggestions module. Fixes B1–B9. `data:update` (built as batched `/cards/collection` lookups, not a bulk snapshot) and `data:verify` | Unit suite green; journeys green; no runtime request to `api.scryfall.com` |
| 3. Layout | Remove Bootstrap CSS; new app-shell grid; header; card stage with layered images and one coordinate system (art-first on phones, framed on desktop); answer in the field; inert touch display and mode switching; suggestion strip; info dialog; desktop two-column (replaced by one column in Phase 4, see 4.8) | Card-size, clearance, overflow, shift and position tests green across the matrix |
| 4. Polish | Theme; edition picker (with the timer-pause rule); CSS spinner; high-res frames; fonts; image re-encoding | Picker, spinner, axe and display-mode tests green; screenshots reviewed |
| 5. Ship + extras | README, persistent stats, art preloading, favicon and link previews | Local validation and deployment rehearsal |

## 9. Decisions

- ~~Q1. Art-first mode~~ **Decided:** art-first on phones, with the card pulling back on reveal; framed card with a fade-in on desktop and tablet (4.7).
- ~~Q2. CSS approach~~ **Decided:** plain modern CSS.
- Group editions by set type, newest first within each group.
- Deploy the static site from `prod`. Run tests locally.
- ~~Q7. Current WIP~~ **Decided:** commit it on `improvements` as the Phase 0 baseline.
- ~~Q8. Edition picker~~ **Decided:** custom MTG-styled picker (4.3).

## Review log

- **2026-12-10, Codex `gpt-6.2-astra` (xhigh), first review.** 13 findings, all checked against the repo.
  - Adopted:
    - define card size as painted-dimension targets per viewport;
    - one safe-area rule, plus a scroll fallback for short screens;
    - the inert field as a read-only display, with explicit focus and mode-switch rules;
    - keep `_` and explicit name aliases (the `_____` and `Brisela` cases);
    - corrected edition and pack counts, and a mechanical data migration first;
    - phase order: release workflow moves to Phase 1, and Bootstrap's JS goes with jQuery;
    - one card coordinate system;
    - the suggestion strip outside the keyboard, at 44 px, with long-name handling;
    - spinner CSS radius bug fixed, with a real geometry test;
    - Scryfall bulk snapshot with validate-then-replace;
    - fixture rewrite, startup-failure tests and the kept checks.
  - Partly adopted: "style the native select instead". Kept the custom picker but added a timer-pause rule, a TalkBack check and Q8. Moved persisted stats, preloading and OG/favicon to optional Phase 5 extras.
- **2026-12-10, Codex `gpt-6.2-astra` (xhigh), Phase 2 code review.** Fixed before the Phase 2 commit:
  - edition loads use one AbortController with a manual timeout (`AbortSignal.any` needs Safari 17.4+);
  - `base: "./"`, so the build works from any folder (checked by serving `dist/` from a subfolder);
  - a page hidden while the artwork loads starts the round paused;
  - suggestion chips commit on `click`, so a swipe across the strip doesn't pick a name;
  - Tab completes only when that changes the text, so it can't trap focus;
  - suggestions offer only names that score (front face for double-faced cards);
  - `data:update` always takes Scryfall's current URIs, honours `Retry-After` (seconds or date) for 429 and 5xx, and swaps files in with renames and rollback;
  - the revealed card is a real link (keyboard reachable) instead of a clickable canvas;
  - Node 22.18+ (the data scripts run TypeScript directly);
  - a card-count and ID fixture built from the pre-migration commit; the timer bar scales instead of resizing.
  - **Deferred to Phase 3:** a test where a superseded (stale) load *succeeds* late. It needs the controller to be unit-testable, which the Phase 3 restructure of `main.ts` provides. The e2e suite already covers a stale load that's superseded and released.
- **2026-12-10, Codex `gpt-6.2-sol` (high), Phase 2 follow-up 1.** Fixed: when the frame fails while the pack is still downloading, the load is aborted (before, the pack fetch ran on with no timeout); `editions.json` is replaced in one atomic rename. **Deferred edge case:** `data:update` swaps the `cards/` and `set-icons/` directories by moving the old one aside first, so killing the script in that sub-millisecond gap (or building at that instant) would see a missing directory. It's a manual script; `git checkout src/data src/assets/set-icons` restores it.
- **2026-12-10, Codex `gpt-6.2-sol` (high), Phase 2 follow-up 2.** Verified the abort fix. Fixed two rollback bugs in `data:update`: a target is recorded as replaced only after its rename succeeds, a file is restored by renaming its backup straight over it, and rollback carries on past a failed step and reports what it couldn't restore. Further Phase 2 follow-ups are limited to real bugs.

## 10. Out of scope (noted for later)

- Online high scores (README TODO).
- PWA / offline play (`vite-plugin-pwa`), which only helps repeat visits.
- Difficulty modes (shorter timer, art crop zoom), daily challenge, sharing results.
