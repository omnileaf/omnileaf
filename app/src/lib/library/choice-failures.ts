import { CircleAlert } from "@lucide/svelte";

import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";

import type { ChoiceFailures } from "./stored-choice.svelte.ts";

export function choiceFailures(notices: Pick<Notices, "show">): ChoiceFailures {
  return {
    readFailed: (error) => {
      reportError(error);
    },
    notKept: () => {
      notices.show({
        tone: "warning",
        icon: CircleAlert,
        title: m.choice_not_kept(),
      });
    },
  };
}
