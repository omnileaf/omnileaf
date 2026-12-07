import { m } from "#lib/paraglide/messages.js";

export interface MarkAllWords {
  readonly read: () => string;
  readonly unread: () => string;
  readonly oneItem?: {
    readonly read: () => string;
    readonly unread: () => string;
  };
}

export const SERIES_MARK_ALL_WORDS: MarkAllWords = {
  read: m.series_mark_every_read,
  unread: m.series_mark_every_unread,
  oneItem: { read: m.series_mark_as_read, unread: m.series_mark_as_unread },
};

export const VOLUME_MARK_ALL_WORDS: MarkAllWords = {
  read: m.series_mark_every_chapter_read,
  unread: m.series_mark_every_chapter_unread,
};
