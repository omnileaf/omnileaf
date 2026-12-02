import { CircleAlert } from "@lucide/svelte";

import { isCoreFailure } from "#lib/errors/core-failure.ts";

import type { Notice, Notices } from "./notices.ts";

export type Outcome =
  | { readonly status: "ok" }
  | { readonly status: "error"; readonly error: unknown };

export function failureNotice(title: string): Notice {
  return { tone: "warning", icon: CircleAlert, title };
}

export function noticeFailure(
  notices: Pick<Notices, "show">,
  title: string,
): Notice {
  const notice = failureNotice(title);
  notices.show(notice);
  return notice;
}

export function noticeFailureOf(
  notices: Pick<Notices, "show">,
  error: unknown,
  title: string,
): Notice | undefined {
  if (!isCoreFailure(error)) {
    reportError(error);
    return undefined;
  }
  return noticeFailure(notices, title);
}

export function noticeIfFailed(
  notices: Pick<Notices, "show">,
  outcome: Outcome,
  title: string,
): Notice | undefined {
  return outcome.status === "error"
    ? noticeFailureOf(notices, outcome.error, title)
    : undefined;
}
