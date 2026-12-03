import type { IpcError } from "#lib/ipc/bindings.ts";

import { isSameValue } from "./same-value.ts";

type Result<Data> =
  { status: "ok"; data: Data } | { status: "error"; error: IpcError };

export interface ChoiceStorage<Value> {
  readonly read: () => Promise<Result<Value>>;
  readonly store: (value: Value) => Promise<Result<null>>;
  readonly fallback: Value;
}

export interface ChoiceFailures {
  readonly readFailed: (error: IpcError) => void;
  readonly notKept: (error: unknown) => void;
}

export type ChoiceReading<Value> =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly value: Value };

/** A choice this device keeps in the library's database, since the web view's storage may be wiped. */
export class StoredChoice<Value> {
  reading: ChoiceReading<Value> = $state({ kind: "reading" });

  #kept: Value | undefined;
  #stored: Value;
  #successfulStores = 0;
  #unstored: Value | undefined;
  #isStoring = false;

  constructor(
    private readonly storage: ChoiceStorage<Value>,
    private readonly failures: ChoiceFailures,
    kept?: Value,
  ) {
    this.#stored = kept === undefined ? storage.fallback : kept;
    if (kept !== undefined) {
      this.#kept = kept;
      this.reading = { kind: "read", value: kept };
    }
  }

  /** Falls back when the stored choice can't be read, unless one was chosen or kept from before. */
  async load(): Promise<void> {
    const successfulStores = this.#successfulStores;
    const result = await this.storage.read();
    if (result.status === "error") {
      this.failures.readFailed(result.error);
    } else if (successfulStores !== this.#successfulStores) {
      return;
    } else {
      this.#stored = result.data;
    }
    if (this.reading.kind === "reading") {
      this.reading = {
        kind: "read",
        value: result.status === "ok" ? result.data : this.storage.fallback,
      };
      return;
    }
    const kept = this.#kept;
    this.#kept = undefined;
    if (
      result.status === "ok" &&
      kept !== undefined &&
      !isSameValue(result.data, kept)
    ) {
      this.reading = { kind: "read", value: result.data };
    }
  }

  /** Uses the choice at once and stores it after any store under way, so the one chosen last is the one kept; a choice that can't be stored goes back to the last one that was. */
  choose(value: Value): void {
    this.#kept = undefined;
    this.reading = { kind: "read", value };
    this.#unstored = value;
    if (!this.#isStoring) {
      void this.#storeUntilKept();
    }
  }

  #goBackIfNothingNewer(): void {
    if (this.#unstored === undefined) {
      this.reading = { kind: "read", value: this.#stored };
    }
  }

  async #storeUntilKept(): Promise<void> {
    this.#isStoring = true;
    try {
      for (
        let value = this.#unstored;
        value !== undefined;
        value = this.#unstored
      ) {
        this.#unstored = undefined;
        const result = await this.storage.store(value);
        if (result.status === "ok") {
          this.#stored = value;
          this.#successfulStores += 1;
        } else {
          this.#goBackIfNothingNewer();
          this.failures.notKept(result.error);
        }
      }
    } finally {
      this.#isStoring = false;
    }
  }
}
