# Manual checks on a real phone

The Playwright suite emulates phones, tablets and desktops in three engines. These checks cover what emulation can't confirm. These optional checks are useful after large layout changes on whatever phones are at hand (ideally one iPhone in Safari and one Android phone in Chrome). Mark a check N/A when the phone can't do it.

## Setup

1. On the computer: `pnpm install`, then `pnpm build && pnpm preview --host`.
2. On the phone, joined to the same network and with internet access (the artwork loads from Scryfall), open the **Network** address Vite prints.
3. Stop the preview server before running `pnpm e2e`, which needs port 8267.

Use the local build when the public site is running a different revision.

**Starting a round:** open the edition picker, tap **Core**, choose **Limited Edition Alpha**, tap **Play**, and wait for **Give Up**. The game's keys work only during a round. Each round lasts 12 seconds; tap **Next Card** for another one.

## Layout and safe areas

- [ ] Portrait, at the phone's normal text size: the banner, toolbar, card, timer, guess field and keyboard all fit without scrolling. Nothing sits under the notch, the Dynamic Island, the home indicator or the browser's toolbars. (With large text, or on a very short screen, the game area scrolls instead. Check that every control can still be reached.)
- [ ] Landscape: the card is on the left and the controls on the right. Nothing is hidden behind the notch on either side.
- [ ] Rotate in the middle of a round and while a card is being revealed: the layout settles in the new orientation and nothing is left half-drawn.
- [ ] Where the browser lets you hide and show its toolbars (in Safari, the page menu's **Hide Toolbar**), do it during a round. The keyboard stays at the bottom, and every control stays reachable. N/A if the browser has no way to do it.

## Typing

- [ ] Tapping the guess field, the keys or the edition picker never opens the phone's own keyboard. Only the game's keyboard appears.
- [ ] Start a round and type fast with two thumbs: no letters are lost, none are doubled, and the page doesn't zoom on a double tap.
- [ ] Type `ai`: the suggestion strip shows **Air Elemental**, and tapping it fills it in. Suggestions appear after two letters.
- [ ] Type `w` until the text runs past the field, then type `a`: the `a` (the newest letter) is in view.
- [ ] Give up: the answer appears in the field. To check a long answer, choose Unhinged and play until a long name comes up (its longest is 141 characters), give up, and swipe up inside the field to read the rest.

## Edition picker

- [ ] The picker opens as a sheet from the bottom. It scrolls smoothly, and the page behind it doesn't scroll.
- [ ] The group chips jump to their group. Tapping outside the sheet, or tapping **Close**, closes it.
- [ ] Start a round, open the picker, and wait longer than 12 seconds. Close it without choosing: the same round continues where it was paused.
- [ ] Start a round, open the picker, and choose a **different** edition: the unfinished round is dropped without scoring, the button goes back to **Play**, and the next card comes from the new edition.

## Screen readers (TalkBack on Android, VoiceOver on iOS)

Move through the page by swiping:

- [ ] The edition button reads as "Edition:" followed by the edition's name, and double-tapping opens the picker.
- [ ] In the picker, swiping moves through the editions and double-tapping chooses one. Focus goes back to the edition button when the picker closes.
- [ ] The guess field (read-only, labelled as the card name) and the action button can be reached and are read out.
- [ ] Activate a few game keys, then swipe back to the guess field: it reads what was typed.

Announced without moving focus:

- [ ] When a round ends, the result is announced ("Answer: …" or "Correct! …"). The tally isn't expected to be announced.

## Look

- [ ] Fonts. The text appears only once its fonts have loaded, and never changes font while it is on screen (on a very slow connection it gives up after 3 seconds and stays in the fallback font for that visit). The title is in its decorative title font (Satans). The info panel headers, the picker's title and the action button are in Cinzel; the edition name, the panels' subheadings and text are in Crimson Pro. The guess field and the suggestions use the system font on purpose.
- [ ] The frames, set symbols and banner are crisp at the phone's pixel density.
- [ ] Give up on a card with a black border (any Alpha card): the revealed card stands out clearly from the blue page, and its rounded corners show no dark square behind them.
- [ ] With a slow connection (or the network throttled from a desktop's remote inspector), reload, then start a round: while "Loading edition…" and then "Loading artwork…" show, the five coloured mana orbs (white, blue, black, red, green) spin centred in the card's opening, and each colour is easy to tell apart.

## Repeat rounds and scores

- [ ] Tap **Give Up**, then **Next Card**, then **Give Up** as soon as the button is available. The card should pull back without a second border or lingering outline.
- [ ] Open the info panel and check the score after reloading. After eight rounds the same rank should appear. Cancel **Reset score** and check the score stays the same. Confirm the reset only on a test profile.

## Runs

| Date | Device | OS | Browser | Result |
|---|---|---|---|---|
| | | | | |
