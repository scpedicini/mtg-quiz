/** A card that can be shown in a round. */
export interface Card {
  /** Printed card name; split and multi-face cards use "Front // Back". */
  name: string;
  /** Scryfall printing UUID. */
  scryfallId: string;
  /** Gatherer multiverse id, when one exists. */
  multiverseId?: number;
  /** Scryfall `art_crop` image URI (the clue). Filled by `pnpm data:update`. */
  artCrop?: string;
  /** Scryfall `large` image URI of the full card (the reveal). Filled by `pnpm data:update`. */
  image?: string;
  /** Scryfall layout, e.g. `normal`, `split`, `transform`. Drives answer aliases. */
  layout?: string;
  /** Legacy flag for cards whose old Gatherer artwork was a placeholder. */
  isBadCard?: boolean;
}

/** One edition's card list, stored as `src/data/cards/<id>.json`. */
export interface CardPack {
  edition: string;
  cards: Card[];
}

/** Inclusive art-window corners in the blank frame's native pixels. */
export interface ArtWindow {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** The blank card frame drawn around the clue. */
export interface Frame {
  /** File name in `src/assets/frames/`. */
  blank: string;
  width: number;
  height: number;
}

/** Scryfall set metadata, filled by `pnpm data:update`. */
export interface SetInfo {
  code: string;
  releasedAt: string;
  /** Scryfall set_type, e.g. `core`, `expansion`, `masters`, `commander`. */
  type: string;
  /** File name of the set symbol in `src/assets/set-icons/`. */
  icon: string;
}

/** An entry in `src/data/editions.json`. */
export interface Edition {
  /** URL-safe slug; also the pack's file name. */
  id: string;
  name: string;
  playable: boolean;
  /** Why a non-playable edition is excluded. */
  excludedReason?: string;
  cardCount: number;
  frame: Frame;
  /** Clue crop inside the frame; `null` uses the frame's default opening. */
  art: ArtWindow | null;
  set?: SetInfo;
}

/** A player rank, from `src/data/rankings.json`. */
export interface Ranking {
  MinScore: number;
  Name: string;
  Description: string;
}
