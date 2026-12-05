import type { MissingFolder } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";

import type { MissingFolderActions } from "./missing-folder-notices.ts";
import { remedyOf, wordingOf } from "./missing-folder-wording.ts";

export const ALERT_TEXT_BUTTON =
  "border-0 bg-transparent px-md text-current text-native-notice-label/native-notice-label font-native-notice-label tracking-native-notice-label hover:bg-hover active:bg-pressed min-block-native-notice-action";

export interface CardAction {
  readonly label: string;
  readonly run: (event?: MouseEvent) => void;
}

export interface MissingFolderCardContent {
  readonly title: string;
  readonly body: string;
  readonly actions: readonly CardAction[];
}

interface CardAsk {
  readonly missing: MissingFolder;
  readonly shown: MissingFolder;
  readonly isStillFailing: boolean;
  readonly handlers: MissingFolderActions;
  readonly onHide: (missing: MissingFolder) => void;
}

export function missingFolderCardOf({
  missing,
  shown,
  isStillFailing,
  handlers,
  onHide,
}: CardAsk): MissingFolderCardContent {
  const remedy = remedyOf(missing);
  const wording = wordingOf(shown, isStillFailing);
  const find = {
    label: m.missing_find_folder(),
    run: () => {
      handlers.find(missing);
    },
  };
  const hide = {
    label: m.missing_hide_again(),
    run: () => {
      onHide(missing);
    },
  };
  switch (remedy) {
    case "chooseAgain":
      return {
        ...wording,
        actions: [
          {
            label: m.missing_choose_again(),
            run: (event) => {
              const opener = event?.currentTarget;
              handlers.find(
                missing,
                opener instanceof HTMLElement ? opener : undefined,
              );
            },
          },
          {
            label: m.missing_unlink(),
            run: () => {
              handlers.unlink(missing);
            },
          },
        ],
      };
    case "signIn":
      return {
        ...wording,
        actions: [
          {
            label: isStillFailing
              ? m.missing_sign_in_again()
              : m.missing_sign_in(),
            run: () => {
              handlers.signIn(missing);
            },
          },
        ],
      };
    case "tryAgain":
      return {
        ...wording,
        actions: [
          {
            label: m.missing_try_again(),
            run: () => {
              handlers.tryAgain(missing);
            },
          },
        ],
      };
    case "showOrFind":
      return missing.isShownAnyway
        ? {
            title: wording.title,
            body: m.missing_shown_body({ count: missing.hiddenSeries }),
            actions: [find, hide],
          }
        : {
            ...wording,
            actions: [
              {
                label: m.missing_show_anyway(),
                run: () => {
                  handlers.showAnyway(missing);
                },
              },
              find,
            ],
          };
  }
}
