import { reportFailure } from "#lib/errors/report-failure.ts";
import { commands, type ScreenOrientation } from "#lib/ipc/bindings.ts";

import type { BookShown } from "./opened-book.ts";

export type ReaderOrientationChoice = Exclude<
  ScreenOrientation,
  "portraitOnPhones"
>;

let lastTurn: Promise<void> | undefined;

function queueTurn(turn: () => Promise<void>): void {
  lastTurn = (lastTurn ?? Promise.resolve()).then(turn);
}

export class ReaderOrientation {
  #isReading = false;
  #session = 0;
  #request = 0;
  #probe = 0;
  #withdrawnSystemRequest: number | undefined;

  isSupported = $state(false);
  becameUnavailable = $state(false);
  accepted: ReaderOrientationChoice = $state("followDevice");
  pending: ReaderOrientationChoice | undefined = $state();
  failed = $state(false);

  show(shown: BookShown | { readonly kind: "opening" }): void {
    if (shown.kind === "opening") {
      return;
    }
    if (shown.kind !== "found") {
      this.close();
      return;
    }
    if (this.#isReading) {
      return;
    }

    this.#isReading = true;
    this.#session++;
    this.#setPolicy("followDevice");
  }

  close(): void {
    if (!this.#isReading) {
      return;
    }

    this.#isReading = false;
    this.#session++;
    this.#withdrawnSystemRequest = undefined;
    this.isSupported = false;
    this.becameUnavailable = false;
    this.accepted = "followDevice";
    this.pending = undefined;
    this.failed = false;
    this.#setPolicy("portraitOnPhones");
  }

  refresh(): void {
    if (!this.#isReading) {
      return;
    }
    const session = this.#session;
    const probe = ++this.#probe;
    void this.#checkSupport(session, probe);
  }

  choose(choice: ReaderOrientationChoice): void {
    if (!this.isSupported || choice === (this.pending ?? this.accepted)) {
      return;
    }

    const session = this.#session;
    const request = ++this.#request;
    this.pending = choice;
    this.failed = false;
    queueTurn(async () => {
      if (session !== this.#session || request !== this.#request) {
        return;
      }

      const accepted = await this.#turn(choice);
      if (session !== this.#session) {
        return;
      }
      if (accepted && (this.isSupported || choice === "followDevice")) {
        this.accepted = choice;
      }
      const needsFallback = request === this.#withdrawnSystemRequest;
      if (needsFallback) {
        this.#withdrawnSystemRequest = undefined;
      }
      if (request === this.#request) {
        this.pending = undefined;
        this.failed = !accepted && !needsFallback;
        if (!accepted && needsFallback) {
          this.#setPolicy("followDevice");
        }
        this.refresh();
      }
    });
  }

  async #checkSupport(session: number, probe: number): Promise<void> {
    try {
      const result = await commands.screenOrientationSupported();
      if (session === this.#session && probe === this.#probe) {
        this.#updateSupport(result.status === "ok" && result.data);
      }
    } catch (error) {
      if (session === this.#session && probe === this.#probe) {
        reportFailure(error);
        this.#updateSupport(false);
      }
    }
  }

  #updateSupport(supported: boolean): void {
    if (supported === this.isSupported) {
      return;
    }

    this.isSupported = supported;
    this.becameUnavailable = !supported;
    if (supported) {
      return;
    }

    if (this.pending === "followDevice") {
      this.#withdrawnSystemRequest = this.#request;
      this.accepted = "followDevice";
      return;
    }

    const hadManualPreference =
      this.accepted !== "followDevice" || this.pending !== undefined;
    this.#request++;
    this.accepted = "followDevice";
    this.pending = undefined;
    this.failed = false;
    if (hadManualPreference) {
      this.#setPolicy("followDevice");
    }
  }

  #setPolicy(policy: ScreenOrientation): void {
    const session = this.#session;
    queueTurn(async () => {
      if (session === this.#session) {
        await this.#turn(policy);
      }
    });
  }

  async #turn(orientation: ScreenOrientation): Promise<boolean> {
    try {
      return (await commands.orientScreen(orientation)).status === "ok";
    } catch (error) {
      reportFailure(error);
    }
    return false;
  }
}
