import { noticeFailure } from "#lib/notices/notice-failure.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

import type { ChoiceFailures } from "./stored-choice.svelte.ts";

export function choiceNotKept(notices: Pick<Notices, "show">): void {
  noticeFailure(notices, m.choice_not_kept());
}

export function choiceFailures(notices: Pick<Notices, "show">): ChoiceFailures {
  return {
    readFailed: (error) => {
      reportError(error);
    },
    notKept: () => {
      choiceNotKept(notices);
    },
  };
}
