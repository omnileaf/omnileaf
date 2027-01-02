import type { ChangeKind } from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";

/** How many notes the notice after an update shows at most. */
export const MOST_NOTES_SHOWN = 5;

export const KIND_HEADINGS = {
  breaking: m.whats_new_kind_breaking,
  sec: m.whats_new_kind_sec,
  feat: m.whats_new_kind_feat,
  perf: m.whats_new_kind_perf,
  fix: m.whats_new_kind_fix,
} satisfies Record<ChangeKind, () => string>;
