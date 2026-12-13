/** Letter rows of the on-screen keyboard. */
export const LETTERS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
/**
 * Second layer. Matching ignores accents and punctuation, so only digits and `_`
 * (Unhinged's "_____") are needed; a few common symbols are kept for natural typing.
 */
export const SYMBOLS = ["1234567890", '_&!?,.:/"'];
/** Bottom row: layer switch, apostrophe, space, hyphen, backspace. */
export const BOTTOM = ["layer", "'", " ", "-", "Backspace"];

/** Every character the keyboard can type (used by tests to prove each card name is typeable). */
export const KEYBOARD_CHARACTERS: ReadonlySet<string> = new Set(
  [...LETTERS, ...SYMBOLS, BOTTOM.filter((k) => k.length === 1).join("")].join(""),
);
