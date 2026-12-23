import {
  inReadingOrder,
  type ReadingDirection,
  type ReadingMode,
} from "#lib/reader/reading-direction.svelte.ts";
import type { KeyPress, Platform } from "#lib/ipc/bindings.ts";
import { usesCommandKey } from "#lib/page/platform.ts";
import type { Shortcut } from "#lib/shortcut.ts";

export type ReaderAction =
  | "next"
  | "previous"
  | "first"
  | "last"
  | "toggleControls"
  | "fullScreen"
  | "leave"
  | "zoomIn"
  | "zoomOut"
  | "zoomFit"
  | "shortcuts"
  | "jump"
  | "back"
  | "toggleAutoScroll";

const ARROWS: ReadonlySet<string> = new Set(["ArrowLeft", "ArrowRight"]);

type ReaderKey = Pick<Shortcut, "key" | "shift"> & {
  readonly action: ReaderAction;
  readonly isCommand?: boolean;
};

const READER_KEYS: readonly ReaderKey[] = [
  { key: "ArrowRight", shift: false, action: "next" },
  { key: "PageDown", shift: false, action: "next" },
  { key: " ", shift: false, action: "next" },
  { key: "ArrowLeft", shift: false, action: "previous" },
  { key: "PageUp", shift: false, action: "previous" },
  { key: " ", shift: true, action: "previous" },
  { key: "Home", shift: false, action: "first" },
  { key: "End", shift: false, action: "last" },
  { key: "Escape", shift: false, action: "leave" },
  { key: "m", action: "toggleControls" },
  { key: "f", action: "fullScreen" },
  { key: "?", action: "shortcuts" },
  { key: "g", action: "jump" },
  { key: "=", isCommand: true, action: "zoomIn" },
  { key: "+", isCommand: true, action: "zoomIn" },
  { key: "-", isCommand: true, action: "zoomOut" },
  { key: "0", isCommand: true, action: "zoomFit" },
];

const STRIP_KEYS: readonly ReaderKey[] = [
  { key: "ArrowDown", shift: false, action: "next" },
  { key: "ArrowUp", shift: false, action: "previous" },
];

function isPageTurn(action: ReaderAction): action is "next" | "previous" {
  return action === "next" || action === "previous";
}

/** Back the way the platform's own apps go back: ⌘ [ on Apple's, Alt ← elsewhere. */
export function backShortcut(
  platform: Platform,
  run: Shortcut["run"],
): Shortcut {
  return usesCommandKey(platform)
    ? { key: "[", command: platform, run }
    : { key: "ArrowLeft", alt: true, run };
}

function pressOf(event: KeyboardEvent): KeyPress {
  return event.repeat ? "held" : "pressed";
}

/** The reader's keys, with the arrows turning the way the book reads. */
export function readerShortcuts(
  act: (action: ReaderAction, press: KeyPress) => void,
  direction: () => ReadingDirection,
  platform: Platform,
  mode: ReadingMode,
  isAutoScrolling: boolean,
): Shortcut[] {
  const isStrip = mode === "longStrip";
  const actionKeys = [...READER_KEYS, ...(isStrip ? STRIP_KEYS : [])].map(
    ({ action, isCommand = false, ...keys }): Shortcut => ({
      ...keys,
      ...(isCommand ? { command: platform } : {}),
      run: (event: KeyboardEvent) => {
        const press = pressOf(event);
        if (isAutoScrolling && keys.key === " " && keys.shift === false) {
          act("toggleAutoScroll", press);
          return;
        }
        act(
          !isStrip && ARROWS.has(keys.key) && isPageTurn(action)
            ? inReadingOrder(action, direction())
            : action,
          press,
        );
      },
    }),
  );
  return [
    ...actionKeys,
    backShortcut(platform, (event) => {
      act("back", pressOf(event));
    }),
  ];
}
