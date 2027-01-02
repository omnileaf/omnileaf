import type { Attachment } from "svelte/attachments";

import type { ResolvedPathname } from "$app/types";
import type { OpenedBook } from "#lib/ipc/bindings.ts";

import type { AutoScrollSpeed } from "./auto-scroll.ts";
import type { ReaderControls } from "./reader-controls.svelte.ts";
import type { ReaderEntrance } from "./reader-entrance.ts";
import type { ReaderAction } from "./reader-keys.ts";
import type { ReaderSettings } from "./reader-settings.svelte.ts";
import type { ReaderWayBack } from "./reader-way-back.ts";
import type { SeriesReadingDirection } from "./reading-direction.svelte.ts";
import type { Spread } from "./spreads.ts";

export type PageMode = "full" | "guided" | "split";

/** How tall the bars stand, in pixels, which the page makes room for. */
export class BarHeights {
  top = $state(0);
  bottom = $state(0);
}

interface BarsPlace {
  readonly areShown: boolean;
  /** Whether a side panel as tall as the reader has taken the bars' place. */
  readonly areAway: boolean;
  readonly isPageCovered: boolean;
  readonly isBesidePanel: boolean;
  /** The class that keeps clear of an open panel, when one takes room. */
  readonly panelRoom: string | false;
  readonly readerHeight: number;
  readonly entrance: ReaderEntrance;
  /** Lets a swipe that begins on a bar turn the page, where the reader takes swipes itself. */
  readonly hearsSwipes: Attachment<HTMLElement> | false;
}

interface BarsPages {
  readonly shown: number;
  readonly spread: Spread;
  readonly spreads: readonly Spread[];
  readonly areBlank: boolean;
  /** The page to go back to after a jump, when there is one. */
  readonly returnPage: number | undefined;
  readonly goBack: () => void;
  readonly goTo: (index: number) => void;
  readonly holdSlider: (isHeld: boolean) => void;
  readonly keepsFocusInBook: Attachment<HTMLElement>;
}

interface BarsStrip {
  readonly isChosen: boolean;
  readonly isShown: boolean;
  readonly progress: number;
  readonly pageAlong: (along: number) => number;
  readonly scrubTo: (along: number) => void;
  readonly seekTo: (index: number) => void;
}

interface BarsAutoScroll {
  readonly state: "off" | "running" | "paused";
  readonly speed: AutoScrollSpeed;
  readonly start: () => void;
  readonly stop: () => void;
  readonly toggle: () => void;
  readonly openSpeed: (event: MouseEvent) => void;
}

interface BarsBookmark {
  readonly isOn: boolean;
  readonly isPending: boolean;
  readonly endSettle: (() => void) | undefined;
  readonly toggle: () => void;
}

interface BarsPanels {
  readonly isPreviewingSettings: boolean;
  readonly areSettingsOpen: boolean;
  readonly areShortcutsOpen: boolean;
  readonly isJumpOpen: boolean;
  readonly isPageJumpOpen: boolean;
  readonly isAnyOpen: boolean;
  readonly toggleSettings: (event: MouseEvent) => void;
  readonly jump: (event: MouseEvent) => void;
  readonly holdControls: (isOpen: boolean) => void;
}

interface BarsMenu {
  readonly pageMode: PageMode;
  readonly canChoosePageMode: boolean;
  readonly choosePageMode: (mode: Exclude<PageMode, "full">) => void;
  readonly showFullPage: () => void;
  readonly savePanel: (() => void) | undefined;
  readonly useAsCover: (() => void) | undefined;
  readonly jumpToPage: () => void;
  readonly markRead: () => void;
}

interface OutsideLibraryNotice {
  readonly isShown: boolean;
  readonly isAnnounced: boolean;
  readonly addFolder: () => void;
}

/** The open reader as its bars see it: each value is read from that reader when it is asked for, so the bars have nothing of their own to fall behind. */
export interface BarsReader {
  readonly book: OpenedBook;
  /** The book as it is named on screen, which Screenshot mode changes. */
  readonly named: OpenedBook;
  readonly seriesHref: ResolvedPathname;
  readonly wayBack: ReaderWayBack;
  readonly isProgressLocked: boolean;
  readonly reading: SeriesReadingDirection;
  readonly settings: ReaderSettings;
  readonly controls: ReaderControls;
  readonly place: BarsPlace;
  readonly pages: BarsPages;
  readonly strip: BarsStrip;
  readonly autoScroll: BarsAutoScroll;
  /** Absent for a book that takes no bookmarks. */
  readonly bookmark: BarsBookmark | null;
  readonly panels: BarsPanels;
  readonly menu: BarsMenu;
  readonly outsideLibrary: OutsideLibraryNotice;
  readonly act: (action: ReaderAction) => void;
  readonly leave: () => void;
  readonly focusPage: () => void;
}
