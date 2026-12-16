import { commands } from "#lib/ipc/bindings.ts";

import {
  type CaptureFailure,
  ReportScreenshot,
  type ScreenshotBackend,
} from "./report-screenshot.svelte.ts";

export type { CaptureFailure };

export interface HistoryModel {
  readonly isMoving: boolean;
  readonly isPassingThrough: boolean;
}

export type CapturePhase = "off" | "choosing" | "capturing";

export type CaptureStart = "add" | "retake";

export interface CapturePreparation {
  /** Answers once the screen has drawn in Screenshot mode for the picture `id`; false refuses the picture. */
  ready(id: string): Promise<boolean>;
  /** False once the page changed after it was checked, so a picture taken since cannot be trusted. */
  isUndisturbed(): boolean;
  /** Why `ready` refused, when it knows better than that the picture failed. */
  failure(): CaptureFailure | undefined;
  /** Puts Screenshot mode back as it was, whether or not a picture was taken. */
  release(): void;
}

/** Why a picture cannot be taken: before Capture's press changes anything, or after the attempt, told once back on the report. */
export type CaptureRefusal = "editing" | "overlay" | CaptureFailure;

export interface CaptureEnvironment {
  /** Why this screen cannot be pictured now, checked before anything changes, so nothing open or typed is lost. */
  refusal(): CaptureRefusal | undefined;
  sayRefused(refusal: CaptureRefusal): void;
  goTo(path: string): Promise<void>;
  goToReport(): Promise<void>;
  prepareCapture(): CapturePreparation;
}

const LIBRARY = "/";
const SETTINGS = "/settings";

function isInSettings(path: string): boolean {
  return path === SETTINGS || path.startsWith(`${SETTINGS}/`);
}

/** The report's draft and the capture that leaves the report to picture the screen with the problem, kept across the screens visited meanwhile. */
export class ReportCapture {
  phase = $state<CapturePhase>("off");
  replyTo = $state("");
  startedBy = $state<CaptureStart>("add");
  focusOnReturn = $state<"start">();
  needsFocus = false;
  keepsReport = false;
  readonly screenshot: ReportScreenshot;
  #firstScreen = "";
  #shownPath = $state("");
  #lastOutsideSettings: string | undefined;
  #historyModel: HistoryModel | undefined;

  constructor(
    backend: ScreenshotBackend,
    private environment: CaptureEnvironment,
  ) {
    this.screenshot = new ReportScreenshot(backend);
  }

  /** The app's own history model, which steps back through history itself when it moves between screens. */
  useHistoryModel(model: HistoryModel): void {
    this.#historyModel = model;
  }

  /** True while the app is stepping through history itself, so the step is not the person's Back. */
  get isHistoryMovedByApp(): boolean {
    return (
      this.#historyModel !== undefined &&
      (this.#historyModel.isMoving || this.#historyModel.isPassingThrough)
    );
  }

  /** The app's layout lends the navigation and Screenshot mode a capture needs once it is mounted. */
  useEnvironment(environment: CaptureEnvironment): void {
    this.environment = environment;
  }

  get isActive(): boolean {
    return this.phase !== "off";
  }

  /** Back ends capturing only on the screen it started on; elsewhere it moves through the app as usual. */
  get isOnFirstScreen(): boolean {
    return this.phase === "choosing" && this.#shownPath === this.#firstScreen;
  }

  followNavigation(path: string): void {
    this.#shownPath = path;
    if (!isInSettings(path)) {
      this.#lastOutsideSettings = path;
    }
  }

  async start(startedBy: CaptureStart): Promise<void> {
    this.startedBy = startedBy;
    this.focusOnReturn = undefined;
    this.keepsReport = true;
    this.screenshot.failure = undefined;
    this.#firstScreen = this.#lastOutsideSettings ?? LIBRARY;
    this.needsFocus = true;
    this.phase = "choosing";
    await this.environment.goTo(this.#firstScreen);
  }

  async take(): Promise<void> {
    if (this.phase !== "choosing") {
      return;
    }
    const refusal = this.environment.refusal();
    if (refusal !== undefined) {
      this.environment.sayRefused(refusal);
      return;
    }
    this.phase = "capturing";
    const preparation = this.environment.prepareCapture();
    const isTaken = await this.screenshot
      .capture(
        (id) => preparation.ready(id),
        () => preparation.isUndisturbed(),
      )
      .finally(() => {
        preparation.release();
      });
    if (!this.#isCapturing()) {
      return;
    }
    this.focusOnReturn = isTaken ? undefined : "start";
    if (!isTaken && this.screenshot.failure !== undefined) {
      this.screenshot.failure =
        preparation.failure() ?? this.screenshot.failure;
    }
    await this.#returnToReport();
    if (this.screenshot.failure !== undefined) {
      this.environment.sayRefused(this.screenshot.failure);
    }
  }

  async cancel(): Promise<void> {
    if (this.phase === "off") {
      return;
    }
    this.screenshot.abandon();
    this.focusOnReturn = "start";
    await this.#returnToReport();
  }

  /** Going to the background ends capturing, except a trip to a picker or file manager the app opened while the person was still choosing a screen: they come back to it. */
  async leaveForBackground(isOwnScreen = false): Promise<void> {
    if (isOwnScreen && this.phase === "choosing") {
      return;
    }
    await this.cancel();
  }

  /** The report page went away: unless a capture took the person elsewhere, its draft goes too. */
  reportLeft(): void {
    if (this.phase !== "off") {
      return;
    }
    this.replyTo = "";
    this.keepsReport = false;
    this.focusOnReturn = undefined;
    this.screenshot.forget();
  }

  picturesForgotten(): void {
    this.screenshot.forget();
    if (this.phase !== "off") {
      void this.cancel();
    }
  }

  #isCapturing(): boolean {
    return this.phase === "capturing";
  }

  async #returnToReport(): Promise<void> {
    this.phase = "off";
    await this.environment.goToReport();
  }
}

const UNMOUNTED: CaptureEnvironment = {
  refusal: () => "overlay",
  sayRefused: () => undefined,
  goTo: () => Promise.resolve(),
  goToReport: () => Promise.resolve(),
  prepareCapture: () => ({
    ready: () => Promise.resolve(false),
    isUndisturbed: () => false,
    failure: () => "unavailable",
    release: () => undefined,
  }),
};

let documentCapture: ReportCapture | undefined;

/** One capture per document, since the report's draft must outlive the report page while the person goes to the screen with the problem. */
export function reportCaptureForDocument(): ReportCapture {
  documentCapture ??= new ReportCapture(commands, UNMOUNTED);
  return documentCapture;
}
