import { choiceNotKept } from "#lib/library/choice-failures.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";
import {
  commands,
  type IpcError,
  type NotificationAccess,
  type UpdateNoticeTurning,
  type UpdateNoticeWords,
  type UpdateNotices,
} from "#lib/ipc/bindings.ts";

type Answered<Data> =
  | { readonly status: "ok"; readonly data: Data }
  | { readonly status: "error"; readonly error: IpcError };

export interface UpdateNoticeAsks {
  readonly read: () => Promise<Answered<UpdateNotices>>;
  readonly turnOn: () => Promise<Answered<UpdateNoticeTurning>>;
  readonly turnOff: () => Promise<Answered<null>>;
  readonly rememberWords: (words: UpdateNoticeWords) => Promise<Answered<null>>;
}

const UPDATE_NOTICE_ASKS: UpdateNoticeAsks = {
  read: commands.updateNotices,
  turnOn: commands.turnUpdateNoticesOn,
  turnOff: commands.turnUpdateNoticesOff,
  rememberWords: commands.rememberUpdateNoticeWords,
};

const VERSION_PLACEHOLDER = "{version}";

export function noticeWords(): UpdateNoticeWords {
  return {
    channel: m.update_notice_channel(),
    title: m.about_update_available({ version: VERSION_PLACEHOLDER }),
    viewRelease: m.update_banner_view_release(),
    skip: m.update_banner_skip(),
  };
}

export interface UpdateNoticeFailures {
  readonly report: (error: unknown) => void;
  readonly notKept: (error: unknown) => void;
}

export class UpdateNoticeSetting {
  isOn = $state(false);
  access: NotificationAccess | undefined = $state();
  isBlocked = $state(false);
  isAsking = $state(false);

  constructor(
    private readonly failures: UpdateNoticeFailures,
    private readonly asks: UpdateNoticeAsks,
  ) {}

  async load(): Promise<void> {
    const read = await this.asks.read();
    if (read.status === "error") {
      this.#report(read.error);
      return;
    }
    this.access = read.data.access;
    this.isOn = read.data.isOn && read.data.canShow;
    this.isBlocked = read.data.isOn && !read.data.canShow;
  }

  async turnOn(words: UpdateNoticeWords): Promise<void> {
    this.isAsking = true;
    try {
      const remembered = await this.asks.rememberWords(words);
      if (remembered.status === "error") {
        this.#sayNotKept(remembered.error);
        return;
      }
      const turned = await this.asks.turnOn();
      if (turned.status === "error") {
        this.#sayNotKept(turned.error);
        return;
      }
      this.isOn = turned.data === "turnedOn";
      this.isBlocked = turned.data === "blocked";
    } finally {
      this.isAsking = false;
    }
  }

  async keepWords(words: UpdateNoticeWords): Promise<void> {
    const remembered = await this.asks.rememberWords(words);
    if (remembered.status === "error") {
      this.#report(remembered.error);
    }
  }

  async turnOff(): Promise<void> {
    const turned = await this.asks.turnOff();
    if (turned.status === "error") {
      this.#sayNotKept(turned.error);
      return;
    }
    this.isOn = false;
  }

  #report(error: unknown): void {
    const { report } = this.failures;
    report(error);
  }

  #sayNotKept(error: unknown): void {
    const { notKept } = this.failures;
    notKept(error);
  }
}

let appUpdateNotices: UpdateNoticeSetting | undefined;

export function startUpdateNotices(
  notices: Pick<Notices, "show">,
): UpdateNoticeSetting {
  appUpdateNotices ??= new UpdateNoticeSetting(
    {
      report: (error) => {
        reportError(error);
      },
      notKept: (error) => {
        choiceNotKept(notices, error);
      },
    },
    UPDATE_NOTICE_ASKS,
  );
  return appUpdateNotices;
}

export function updateNoticesForApp(): UpdateNoticeSetting {
  if (appUpdateNotices === undefined) {
    throw new Error("the update notices start with the app");
  }
  return appUpdateNotices;
}
