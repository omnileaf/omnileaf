import type { commands } from "#lib/ipc/bindings.ts";

export type ScreenshotBackend = Pick<
  typeof commands,
  "captureProblemReportScreenshot" | "discardProblemReportScreenshot"
>;

/** Why a picture was not taken: the screen kept changing, commands could not be followed to know when it had settled, or the phone could not take it. */
export type CaptureFailure =
  "changing" | "unavailable" | "failed" | "unnumbered";

interface ReportImage {
  readonly id: string;
  readonly source: string;
}

export class ReportScreenshot {
  capturing = $state<string>();
  checking = $state<ReportImage>();
  accepted = $state<ReportImage>();
  included = $state(false);
  failure = $state<CaptureFailure>();
  #decodedPreview = $state<string>();

  constructor(private readonly backend: ScreenshotBackend) {}

  get failed(): boolean {
    return this.failure !== undefined;
  }

  get attachmentId(): string | null {
    return this.capturing === undefined && this.included
      ? (this.accepted?.id ?? null)
      : null;
  }

  get canAccept(): boolean {
    return (
      this.checking !== undefined && this.checking.id === this.#decodedPreview
    );
  }

  async decodePreview(id: string, element: HTMLImageElement): Promise<void> {
    try {
      await element.decode();
      if (this.checking?.id === id) {
        this.#decodedPreview = id;
      }
    } catch {
      if (this.checking?.id === id) {
        this.cancelCheck();
        this.failure = "failed";
      }
    }
  }

  /** Takes a new picture once `ready` says the screen is in Screenshot mode, keeping the earlier picture until the new one is used. */
  async capture(
    ready: (id: string) => Promise<boolean>,
    isUndisturbed: () => boolean = () => true,
  ): Promise<boolean> {
    this.cancelCheck();
    this.failure = undefined;
    const id = crypto.randomUUID();
    this.capturing = id;
    try {
      const isReady = await ready(id);
      if (this.capturing !== id) {
        return false;
      }
      if (!isReady) {
        this.failure = "failed";
        return false;
      }
      const captured = await this.backend.captureProblemReportScreenshot(id);
      if (this.capturing !== id) {
        this.discard(id);
        return false;
      }
      if (captured.status === "error") {
        this.failure = "failed";
        return false;
      }
      if (!isUndisturbed()) {
        this.discard(id);
        this.failure = "changing";
        return false;
      }
      this.checking = { id, source: `data:image/png;base64,${captured.data}` };
      return true;
    } catch {
      if (this.capturing === id) {
        this.failure = "failed";
      }
      return false;
    } finally {
      if (this.capturing === id) {
        this.capturing = undefined;
      }
    }
  }

  accept(): void {
    if (!this.canAccept || this.checking === undefined) {
      return;
    }
    const earlier = this.accepted;
    this.accepted = this.checking;
    this.included = true;
    this.checking = undefined;
    this.#decodedPreview = undefined;
    if (earlier !== undefined) {
      this.discard(earlier.id);
    }
  }

  cancelCheck(): void {
    if (this.checking !== undefined) {
      this.discard(this.checking.id);
      this.checking = undefined;
      this.#decodedPreview = undefined;
    }
  }

  /** The switch turned off: the picture leaves the report and the phone's memory, so nothing is kept that will not be sent. */
  leaveOut(): void {
    const left = this.accepted;
    this.accepted = undefined;
    this.included = false;
    if (left !== undefined) {
      this.discard(left.id);
    }
  }

  abandon(): void {
    const id = this.capturing;
    this.capturing = undefined;
    if (id !== undefined) {
      this.discard(id);
    }
  }

  forget(): void {
    this.abandon();
    this.cancelCheck();
    this.leaveOut();
    this.failure = undefined;
  }

  private discard(id: string): void {
    void this.backend.discardProblemReportScreenshot(id).catch(() => undefined);
  }
}
