import type { MissingFolder, Platform } from "#lib/ipc/bindings.ts";
import { showFolderLabel, showsLibraryFolders } from "#lib/page/show-file.ts";
import { m } from "#lib/paraglide/messages.js";

import type { MissingFolderActions } from "./missing-folder-notices.ts";
import {
  type MissingFolderWording,
  remedyOf,
  shownBodyOf,
  wordingOf,
} from "./missing-folder-wording.ts";

export const ALERT_TEXT_BUTTON =
  "android:native-target border-0 bg-transparent px-md text-current text-native-notice-label/native-notice-label font-native-notice-label tracking-native-notice-label hover:bg-hover active:bg-pressed min-block-native-notice-action";

export interface CardAction {
  readonly label: string;
  readonly name?: string;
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
  /** The ways out that work where the card is shown, so it offers no other. */
  readonly handlers: Partial<MissingFolderActions>;
  readonly platform: Platform;
  readonly isAndroidPhone: boolean;
}

function offeredWith<Handler>(
  handler: Handler | undefined,
  actionOf: (handler: Handler) => CardAction,
): readonly CardAction[] {
  return handler === undefined ? [] : [actionOf(handler)];
}

function openerOf(event: MouseEvent | undefined): HTMLElement | undefined {
  const opener = event?.currentTarget;
  return opener instanceof HTMLElement ? opener : undefined;
}

export function manyFoldersCardOf(
  count: number,
  showNeedsAttention: () => void,
): MissingFolderCardContent {
  return {
    title: m.missing_many_title({ count }),
    body: m.missing_many_body(),
    actions: [{ label: m.missing_many_show(), run: showNeedsAttention }],
  };
}

export function missingFolderCardOf({
  missing,
  shown,
  isStillFailing,
  handlers,
  platform,
  isAndroidPhone,
}: CardAsk): MissingFolderCardContent {
  const remedy = remedyOf(missing);
  const wording = wordingOf(shown, isStillFailing, isAndroidPhone);
  const find = offeredWith(handlers.find, (run) => ({
    label: m.missing_find_folder(),
    run: () => {
      run(missing);
    },
  }));
  const hide = offeredWith(handlers.hide, (run) => ({
    label: m.missing_hide_again(),
    run: () => {
      run(missing);
    },
  }));
  switch (remedy) {
    case "showFolder":
      return looksEmptyCard({
        missing,
        shown,
        wording,
        handlers,
        platform,
      });
    case "chooseAgain":
      return {
        ...wording,
        actions: [
          ...offeredWith(handlers.find, (run) => ({
            label: m.missing_choose_again(),
            run: (event) => {
              run(missing, openerOf(event));
            },
          })),
          ...offeredWith(handlers.unlink, (run) => ({
            label: m.missing_unlink(),
            run: () => {
              run(missing);
            },
          })),
        ],
      };
    case "signIn":
      return {
        ...wording,
        actions: offeredWith(handlers.signIn, (run) => ({
          label: isStillFailing
            ? m.missing_sign_in_again()
            : m.missing_sign_in(),
          run: () => {
            run(missing);
          },
        })),
      };
    case "tryAgain":
      return {
        ...wording,
        actions: offeredWith(handlers.tryAgain, (run) => ({
          label: m.missing_try_again(),
          run: () => {
            run(missing);
          },
        })),
      };
    case "showOrFind":
      return missing.isShownAnyway
        ? {
            title: wording.title,
            body: shownBodyOf(missing),
            actions: [...find, ...hide],
          }
        : {
            ...wording,
            actions: [
              ...offeredWith(handlers.showAnyway, (run) => ({
                label: m.missing_show_anyway(),
                run: () => {
                  run(missing);
                },
              })),
              ...find,
            ],
          };
  }
}

interface LooksEmptyAsk {
  readonly missing: MissingFolder;
  readonly shown: MissingFolder;
  readonly wording: MissingFolderWording;
  readonly handlers: Partial<MissingFolderActions>;
  readonly platform: Platform;
}

function looksEmptyCard({
  missing,
  shown,
  wording,
  handlers,
  platform,
}: LooksEmptyAsk): MissingFolderCardContent {
  const label = showFolderLabel(platform);
  const showFolder = showsLibraryFolders(platform)
    ? offeredWith(handlers.showFolder, (run) => ({
        label,
        name: m.library_show_folder_label({
          action: label,
          name: shown.folder.name,
        }),
        run: () => {
          run(missing);
        },
      }))
    : [];
  const find = offeredWith(handlers.find, (run) => ({
    label: m.missing_find_folder(),
    run: (event) => {
      run(missing, openerOf(event));
    },
  }));
  if (platform === "android") {
    return { ...wording, actions: [...showFolder, ...find] };
  }
  if (missing.isShownAnyway) {
    return {
      title: wording.title,
      body: shownBodyOf(missing),
      actions: [
        ...find,
        ...offeredWith(handlers.hide, (run) => ({
          label: m.missing_hide_again(),
          run: () => {
            run(missing);
          },
        })),
        ...showFolder,
      ],
    };
  }
  return {
    ...wording,
    actions: [
      ...offeredWith(handlers.showAnyway, (run) => ({
        label: m.missing_show_anyway(),
        run: () => {
          run(missing);
        },
      })),
      ...find,
      ...showFolder,
    ],
  };
}
