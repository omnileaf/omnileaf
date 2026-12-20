import { unitList } from "#lib/language/unit-list.ts";
import type { FilterCondition } from "#lib/library/library-listing.ts";
import { m } from "#lib/paraglide/messages.js";
import { getLocale } from "#lib/paraglide/runtime.js";

const ONLY = {
  unread: m.search_only_unread,
  started: m.search_only_started,
  finished: m.search_only_finished,
} as const satisfies Record<FilterCondition, () => string>;

export function narrowedLine(
  conditions: readonly FilterCondition[],
  text: string,
): string | undefined {
  if (conditions.length === 0) {
    return undefined;
  }
  const filters = unitList().format(
    conditions.map((condition, index) =>
      index === 0
        ? ONLY[condition]()
        : ONLY[condition]().toLocaleLowerCase(getLocale()),
    ),
  );
  return text === ""
    ? m.search_narrowed({ filters })
    : m.search_narrowed_matching({ filters, text });
}
