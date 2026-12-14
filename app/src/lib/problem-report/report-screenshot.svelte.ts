import { tick } from "svelte";

import type { commands } from "#lib/ipc/bindings.ts";
import type { ScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

type ScreenshotBackend = Pick<
  typeof commands,
  "captureProblemReportScreenshot" | "discardProblemReportScreenshot"
>;

interface ReportImage {
  readonly id: string;
  readonly source: string;
}

export class ReportScreenshot {
  capturing = $state<string>();
  checking = $state<ReportImage>();
  accepted = $state<ReportImage>();
  included = $state(false);
  failed = $state(false);
  #decodedPreview = $state<string>();
  #releaseMode: (() => void) | undefined;

  constructor(
    private readonly backend: ScreenshotBackend,
    private readonly mode: ScreenshotMode,
  ) {}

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
        this.failed = true;
      }
    }
  }

  async take(): Promise<void> {
    const previous = this.accepted;
    const wasIncluded = this.included;
    this.clear();
    this.failed = false;
    const id = crypto.randomUUID();
    const releaseMode = this.mode.holdForReport();
    this.#releaseMode = releaseMode;
    this.capturing = id;
    this.accepted = previous;
    this.included = wasIncluded;
    try {
      const isMasked = await this.mode.reportMaskIsReady();
      await tick();
      if (this.capturing !== id) {
        return;
      }
      if (!isMasked) {
        this.failed = true;
        return;
      }
      const capture = await this.backend.captureProblemReportScreenshot(id);
      if (this.capturing !== id) {
        this.discard(id);
      } else if (capture.status === "ok") {
        this.checking = {
          id,
          source: `data:image/png;base64,${capture.data}`,
        };
      } else {
        this.failed = true;
      }
    } catch {
      if (this.capturing === id) {
        this.failed = true;
      }
    } finally {
      if (this.capturing === id) {
        this.capturing = undefined;
        this.accepted = undefined;
        this.included = false;
        this.#releaseMode = undefined;
      }
      releaseMode();
    }
  }

  accept(): void {
    if (this.canAccept && this.checking !== undefined) {
      this.accepted = this.checking;
      this.included = true;
      this.checking = undefined;
      this.#decodedPreview = undefined;
    }
  }

  cancelCheck(): void {
    if (this.checking !== undefined) {
      this.discard(this.checking.id);
      this.checking = undefined;
      this.#decodedPreview = undefined;
    }
  }

  clear(): void {
    const id = this.capturing ?? this.checking?.id ?? this.accepted?.id;
    this.capturing = undefined;
    this.checking = undefined;
    this.#decodedPreview = undefined;
    this.accepted = undefined;
    this.included = false;
    this.#releaseMode?.();
    this.#releaseMode = undefined;
    if (id !== undefined) {
      this.discard(id);
    }
  }

  private discard(id: string): void {
    void this.backend.discardProblemReportScreenshot(id).catch(() => undefined);
  }
}
