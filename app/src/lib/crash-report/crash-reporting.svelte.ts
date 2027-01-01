import { createContext } from "svelte";

import { DetailsCopying } from "#lib/copying/details-copying.svelte.ts";
import type {
  commands,
  CrashOrigin,
  CrashReportOffer,
  InterfaceError,
  IpcErrorCode,
} from "#lib/ipc/bindings.ts";

import type { CrashReportChoice, CrashReportSetting } from "./choice.svelte";

export type CrashReportBackend = Pick<
  typeof commands,
  | "offerSavedCrashReport"
  | "offerInterfaceErrorReport"
  | "sendCrashReport"
  | "copyCrashReport"
  | "declineCrashReport"
>;

export type SendFailure = "browserUnavailable" | "notSent";

export type CrashReportPrompt =
  | { readonly kind: "hidden" }
  | { readonly kind: "sending" }
  | {
      readonly kind: "asking";
      readonly details: string;
      readonly origin: CrashOrigin;
      readonly failure: SendFailure | undefined;
    };

const HIDDEN: CrashReportPrompt = { kind: "hidden" };
const SENDING: CrashReportPrompt = { kind: "sending" };

const SEND_OUTCOMES = {
  noCrashReport: undefined,
  browserUnavailable: "browserUnavailable",
  fileManagerUnavailable: "notSent",
  systemSettingsUnavailable: "notSent",
  defaultViewerUnavailable: "notSent",
  folderPickerUnavailable: "notSent",
  folderChooserMissing: "notSent",
  folderUnreadable: "notSent",
  folderNotFound: "notSent",
  folderAlreadyInLibrary: "notSent",
  homeFolderKept: "notSent",
  homeFolderDriveUnfit: "notSent",
  clipboardUnavailable: "notSent",
  crashReportUnavailable: "notSent",
  developmentBuildOnly: "notSent",
  seriesNotFound: "notSent",
  searchTooLong: "notSent",
  cursorForAnotherList: "notSent",
  nameTooLong: "notSent",
  nameEmpty: "notSent",
  textTooLong: "notSent",
  bookNotFound: "notSent",
  bookUnreadable: "notSent",
  bookTookTooLong: "notSent",
  bookNotConnected: "notSent",
  bookTypeUnsupported: "notSent",
  fileTypeRead: "notSent",
  bookmarksNotKept: "notSent",
  bookmarkNoteContainsNul: "notSent",
  bookmarkNotesUnavailable: "notSent",
  bookmarkNotePageOutOfRange: "notSent",
  bookmarkChangeUnavailable: "notSent",
  labelsNotKept: "notSent",
  detailsNotKept: "notSent",
  detailSubmissionUnavailable: "notSent",
  coverPageGone: "notSent",
  coverPageUnsupported: "notSent",
  pickedPictureGone: "notSent",
  coverPickerUnavailable: "notSent",
  tagsChanged: "notSent",
  reportNotSaved: "notSent",
  relayUnreachable: "notSent",
  relayRateLimited: "notSent",
  relayBusy: "notSent",
  replyAddressInvalid: "notSent",
  reportRefused: "notSent",
  appLockUnavailable: "notSent",
  updateCheckUnavailable: "notSent",
  backupsUnavailable: "notSent",
  internal: "notSent",
} as const satisfies Record<IpcErrorCode, SendFailure | undefined>;

export class CrashReporting {
  prompt: CrashReportPrompt = $state(HIDDEN);

  #interfaceErrorOffered = false;

  #hasLookedForSaved = $state(false);

  #isSending = false;

  readonly copying: DetailsCopying;

  constructor(
    private readonly backend: CrashReportBackend,
    private readonly setting: CrashReportSetting,
  ) {
    this.copying = new DetailsCopying(backend.copyCrashReport);
  }

  get isQuiet(): boolean {
    return this.#hasLookedForSaved && this.prompt.kind === "hidden";
  }

  async offerSaved(): Promise<void> {
    try {
      const saved = await this.backend.offerSavedCrashReport();
      if (saved.status === "ok" && saved.data !== null) {
        await this.follow(saved.data);
      }
    } finally {
      this.#hasLookedForSaved = true;
    }
  }

  async offerInterfaceError(error: InterfaceError): Promise<void> {
    if (this.#interfaceErrorOffered) {
      return;
    }
    this.#interfaceErrorOffered = true;
    const offered = await this.backend.offerInterfaceErrorReport(error);
    if (offered.status === "ok") {
      await this.follow(offered.data);
    }
  }

  async sendThisTime(): Promise<void> {
    await this.sendShown();
  }

  async sendAlways(): Promise<void> {
    if (await this.sendShown()) {
      this.setting.choose("always");
    }
  }

  async decline(): Promise<void> {
    this.prompt = HIDDEN;
    await this.backend.declineCrashReport();
  }

  private async follow({ details, origin }: CrashReportOffer): Promise<void> {
    if (this.prompt.kind !== "hidden") {
      return;
    }
    const asking = {
      kind: "asking",
      details,
      origin,
      failure: undefined,
    } as const;
    const outcomes = {
      ask: () => {
        this.prompt = asking;
        return Promise.resolve();
      },
      always: async () => {
        this.prompt = SENDING;
        const failure = await this.send();
        this.prompt = failure === undefined ? HIDDEN : { ...asking, failure };
      },
      never: async () => {
        await this.backend.declineCrashReport();
      },
    } satisfies Record<CrashReportChoice, () => Promise<void>>;
    await outcomes[this.setting.choice]();
  }

  private async sendShown(): Promise<boolean> {
    if (this.#isSending) {
      return false;
    }
    this.#isSending = true;
    try {
      return this.settleSent(await this.send());
    } finally {
      this.#isSending = false;
    }
  }

  private settleSent(failure: SendFailure | undefined): boolean {
    if (failure === undefined) {
      this.prompt = HIDDEN;
      return true;
    }
    if (this.prompt.kind === "asking") {
      this.prompt = { ...this.prompt, failure };
    }
    return false;
  }

  private async send(): Promise<SendFailure | undefined> {
    const sent = await this.backend.sendCrashReport();
    return sent.status === "ok" ? undefined : SEND_OUTCOMES[sent.error.code];
  }
}

export const [getCrashReporting, setCrashReporting] =
  createContext<CrashReporting>();
