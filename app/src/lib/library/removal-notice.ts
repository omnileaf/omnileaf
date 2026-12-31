import { CircleAlert, Trash } from "@lucide/svelte";

import type {
  FileRemoval,
  RemovalReport,
  RemovalTarget,
} from "#lib/ipc/bindings.ts";
import { unitList } from "#lib/language/unit-list.ts";
import type { Notices } from "#lib/notices/notices.ts";
import { m } from "#lib/paraglide/messages.js";
import { standInNumbers } from "#lib/screenshot-mode/stand-in-numbers.ts";
import { fileStandIn, OWN_NAME } from "#lib/screenshot-mode/stand-ins.ts";
import type { SeriesId } from "#lib/series/series-id.ts";

const NAMES_SHOWN = 3;

export function seriesTargets(series: readonly SeriesId[]): RemovalTarget[] {
  return series.map((id) => ({ kind: "series", id }));
}

export function seriesAmong(targets: readonly RemovalTarget[]): SeriesId[] {
  return targets.flatMap((target) =>
    target.kind === "series" ? [target.id] : [],
  );
}

function stayed({ outcome }: FileRemoval): boolean {
  return outcome.kind === "failed";
}

export async function noteRemoval(
  notices: Notices,
  report: RemovalReport,
  usesStandIns: boolean,
): Promise<void> {
  const stuck = report.files.filter(stayed);
  if (stuck.length > 0) {
    const shownName = usesStandIns ? fileStandIn : OWN_NAME;
    const more = stuck.length - NAMES_SHOWN;
    const body = await standInNumbers.composed(() => {
      const names = unitList().format(
        stuck.slice(0, NAMES_SHOWN).map(({ name }) => shownName(name)),
      );
      return m.remove_failed_body({
        names: more > 0 ? `${names} +${String(more)}` : names,
      });
    });
    notices.show({
      tone: "warning",
      icon: CircleAlert,
      title: m.remove_failed_title({ count: stuck.length }),
      body,
    });
    return;
  }
  notices.show({
    tone: "plain",
    icon: Trash,
    title:
      report.removedSeries > 0
        ? m.remove_removed_series({ count: report.removedSeries })
        : m.remove_removed_books({ count: report.removedBooks }),
  });
}
