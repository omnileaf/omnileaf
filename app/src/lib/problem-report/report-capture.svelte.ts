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

/** Off; leaving the report for the first screen; choosing a screen; taking the picture; on the way back to the report. The draft is held in every phase but off. */
export type CapturePhase =
  "off" | "leaving" | "choosing" | "capturing" | "returning";

export type CaptureStart = "add" | "retake";

/** How a screen was reached: the person's own Back, a step the app took through history itself, or any other move. */
export type ArrivedBy = "back" | "app" | "move";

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
export type CaptureRefusal = "report" | "editing" | "overlay" | CaptureFailure;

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
const REPORT = "/settings/about/report";

function isReport(path: string): boolean {
  return path.split("?")[0] === REPORT;
}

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
  #tapOnTheWay: Event | undefined;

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

  /** The capture bar shows from the press of Add a screenshot until the way back to the report starts. */
  get isActive(): boolean {
    return (
      this.phase === "leaving" ||
      this.phase === "choosing" ||
      this.phase === "capturing"
    );
  }

  /** Capture can be pressed only once capturing has landed on a screen other than the report. */
  get canTake(): boolean {
    return this.phase === "choosing" && !isReport(this.#shownPath);
  }

  /** Back ends capturing only on the screen it started on; elsewhere it moves through the app as usual. */
  get isOnFirstScreen(): boolean {
    return this.phase === "choosing" && this.#shownPath === this.#firstScreen;
  }

  /** Follows the screen shown: the person's Back while the move off the report is pending ends capturing, any other screen reached starts choosing, and the report shown on the way back ends it unless the app is only stepping through it. */
  followNavigation(path: string, by: ArrivedBy = "move"): void {
    this.#shownPath = path;
    if (!isInSettings(path)) {
      this.#lastOutsideSettings = path;
    }
    if (this.phase === "leaving" && by === "back") {
      void this.cancel();
    } else if (this.phase === "leaving" && !isReport(path)) {
      this.phase = "choosing";
    } else if (this.phase === "returning" && isReport(path) && by !== "app") {
      this.phase = "off";
    }
  }

  /** Remembers a tap made on the way back, since the report can still land between a link's tap and the move it makes. */
  tapped(tap: Event): void {
    this.#tapOnTheWay = this.phase === "returning" ? tap : undefined;
  }

  /** Holds the draft again when the report is left by a tap made before it was shown. */
  leavingBy(tap: Event): void {
    if (this.phase === "off" && tap === this.#tapOnTheWay) {
      this.phase = "returning";
    }
  }

  async start(startedBy: CaptureStart): Promise<void> {
    this.startedBy = startedBy;
    this.focusOnReturn = undefined;
    this.keepsReport = true;
    this.screenshot.failure = undefined;
    this.#firstScreen = this.#lastOutsideSettings ?? LIBRARY;
    this.needsFocus = true;
    this.phase = "leaving";
    await this.environment.goTo(this.#firstScreen);
  }

  async take(): Promise<void> {
    if (
      this.phase === "leaving" ||
      (this.phase === "choosing" && !this.canTake)
    ) {
      this.environment.sayRefused("report");
      return;
    }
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
    if (!this.isActive) {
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

  /** The report page went away: unless capturing holds the draft, on any of its moves, the draft goes too. */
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
    if (this.isActive) {
      void this.cancel();
    }
  }

  #isCapturing(): boolean {
    return this.phase === "capturing";
  }

  /** Holds the draft until the report is shown again, so a way back cut short leaves no bar and keeps the draft for the next time Report a problem is opened. */
  async #returnToReport(): Promise<void> {
    this.phase = "returning";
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
