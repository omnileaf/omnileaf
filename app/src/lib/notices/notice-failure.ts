import { CircleAlert } from "@lucide/svelte";

import { isCoreFailure } from "#lib/errors/core-failure.ts";

import type { Notice, Notices } from "./notices.ts";

export type Outcome =
  | { readonly status: "ok" }
  | { readonly status: "error"; readonly error: unknown };

export type FailureLapse = Pick<Notice, "mayLapse">;

export const MAY_LAPSE: FailureLapse = { mayLapse: true };

export function failureNotice(title: string, lapse: FailureLapse = {}): Notice {
  return { tone: "warning", icon: CircleAlert, title, ...lapse };
}

export function noticeFailure(
  notices: Pick<Notices, "show">,
  title: string,
  lapse: FailureLapse = {},
): Notice {
  const notice = failureNotice(title, lapse);
  notices.show(notice);
  return notice;
}

export function failureTitleOf(
  error: unknown,
  title: string,
): string | undefined {
  if (!isCoreFailure(error)) {
    reportError(error);
    return undefined;
  }
  return title;
}

export function noticeFailureOf(
  notices: Pick<Notices, "show">,
  error: unknown,
  title: string,
  lapse: FailureLapse = {},
): Notice | undefined {
  const said = failureTitleOf(error, title);
  return said === undefined ? undefined : noticeFailure(notices, said, lapse);
}

export function noticeIfFailed(
  notices: Pick<Notices, "show">,
  outcome: Outcome,
  title: string,
  lapse: FailureLapse = {},
): Notice | undefined {
  return outcome.status === "error"
    ? noticeFailureOf(notices, outcome.error, title, lapse)
    : undefined;
}
