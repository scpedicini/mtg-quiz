# Deferred edge cases

Corner cases raised in reviews and deliberately left alone, with the reason. Revisit if a real
player hits one.

## Phase 3 (layout and interaction)

- **Landscape screens shorter than 375 px (e.g. 667 × 280).** The keyboard ends below the fold on
  first paint and the game scrolls. No current phone has a landscape viewport this short with the
  browser chrome visible; the smallest in the test matrix is 667 × 375.
- **Space and Backspace on short landscape screens are about 37 px tall.** They meet WCAG 2.5.8
  (24 px minimum); only the 44 px enhanced target is missed, and only on screens 600 px tall or less.
- **Enter pressed on the page background while guessing doesn't switch to hardware-keyboard mode.**
  Only printable keys and Backspace switch modes; Enter alone has nothing to type.
- **A letter typed while a button has focus goes into the guess.** Kept on purpose: after tapping
  Next Card the button has focus, and the player's next key must still reach the guess.

## Font loading

- **Text, including enabled controls, stays hidden for up to 3 s on a slow connection** while the
  fonts load. That is the trade for never swapping typeface; the round status still reaches screen
  readers during the wait.
