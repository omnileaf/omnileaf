import { createContext, untrack } from "svelte";

import { isCoreFailure } from "#lib/errors/core-failure.ts";
import { noticeFailureOf } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

export class LabelFailures {
  #session = $state<AbortSignal>();
  readonly #deferred: unknown[] = [];
  readonly #notices: Pick<Notices, "show">;

  constructor(notices: Pick<Notices, "show">) {
    this.#notices = notices;
    $effect(() => {
      if (this.#session === undefined) {
        untrack(() => {
          for (const error of this.#deferred.splice(0)) {
            this.#warn(error);
          }
        });
      }
    });
  }

  open(session: AbortSignal): void {
    this.#session = session;
    session.addEventListener(
      "abort",
      () => {
        if (this.#session === session) {
          this.#session = undefined;
        }
      },
      { once: true },
    );
  }

  report(error: unknown, session: AbortSignal): void {
    if (session.aborted && this.#session !== undefined) {
      this.#deferred.push(error);
    } else {
      this.#warn(error);
    }
  }

  #warn(error: unknown): void {
    noticeFailureOf(
      this.#notices,
      error,
      isTagsChanged(error)
        ? m.library_tags_changed()
        : m.library_labels_failed(),
    );
  }
}

export function isTagsChanged(error: unknown): boolean {
  return isCoreFailure(error) && error.code === "tagsChanged";
}

export const [getLabelFailures, setLabelFailures] =
  createContext<LabelFailures>();
