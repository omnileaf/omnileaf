import { commands, type ScreenOrientation } from "#lib/ipc/bindings.ts";

export type ReaderOrientationChoice = Exclude<
  ScreenOrientation,
  "portraitOnPhones"
>;

let lastTurn: Promise<void> | undefined;

function queueTurn(turn: () => Promise<void>): void {
  lastTurn = (lastTurn ?? Promise.resolve()).then(turn);
}

export class ReaderOrientation {
  #book: string | undefined;
  #session = 0;
  #request = 0;
  #hasManualRequest = false;

  isSupported = $state(false);
  applied: ReaderOrientationChoice = $state("followDevice");
  pending: ReaderOrientationChoice | undefined = $state();
  failed = $state(false);

  show(book: string | undefined): void {
    if (book === this.#book) {
      return;
    }

    const needsPolicy =
      book === undefined || this.#book === undefined || this.#hasManualRequest;
    this.#book = book;
    if (!needsPolicy) {
      return;
    }

    const session = ++this.#session;
    this.#hasManualRequest = false;
    this.isSupported = false;
    this.applied = "followDevice";
    this.pending = undefined;
    this.failed = false;
    queueTurn(async () => {
      if (session !== this.#session) {
        return;
      }
      const supported = await this.#turn(
        book === undefined ? "portraitOnPhones" : "followDevice",
      );
      if (session === this.#session && book !== undefined) {
        this.isSupported = supported === true;
      }
    });
  }

  choose(choice: ReaderOrientationChoice): void {
    if (!this.isSupported || choice === (this.pending ?? this.applied)) {
      return;
    }

    const session = this.#session;
    const request = ++this.#request;
    this.#hasManualRequest = true;
    this.pending = choice;
    this.failed = false;
    queueTurn(async () => {
      if (session !== this.#session || request !== this.#request) {
        return;
      }

      const supported = await this.#turn(choice);
      if (session !== this.#session) {
        return;
      }
      if (supported === true) {
        this.applied = choice;
      }
      if (request === this.#request) {
        this.pending = undefined;
        this.failed = supported !== true;
        this.isSupported = supported !== false;
      }
    });
  }

  async #turn(orientation: ScreenOrientation): Promise<boolean | undefined> {
    try {
      const result = await commands.orientScreen(orientation);
      return result.status === "ok" ? result.data : undefined;
    } catch {
      return undefined;
    }
  }
}
