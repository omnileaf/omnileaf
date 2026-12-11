import type { IconName } from "#lib/icons/names.ts";
import type {
  SeriesDetails,
  SeriesDetailSource,
  SeriesDetailSources,
  SeriesOverview,
} from "#lib/ipc/bindings.ts";
import { m } from "#lib/paraglide/messages.js";

import { sameRoles } from "./creator-role.ts";

export interface SourceLine {
  readonly words: string;
  readonly icon: IconName;
}

const SOURCE_LINES = {
  folderName: () => ({
    words: m.series_detail_from_folder_name(),
    icon: "folder",
  }),
  fileName: () => ({
    words: m.series_detail_from_file_names(),
    icon: "file-text",
  }),
  files: () => ({ words: m.series_detail_from_files(), icon: "file-text" }),
  edited: () => ({ words: m.series_detail_edited_by_you(), icon: "pencil" }),
} satisfies Record<SeriesDetailSource, () => SourceLine>;

export function sourceLine(
  source: SeriesDetailSource | null | undefined,
): SourceLine | undefined {
  return source == null ? undefined : SOURCE_LINES[source]();
}

export function legacyDetailSources(
  overview: SeriesOverview,
  details: SeriesDetails,
): SeriesDetailSources {
  const title = details.title.edited ?? details.title.fromFile;
  const titleSource =
    details.title.edited === null ? details.title.source : "edited";
  const year = details.year;
  const people = details.people.edited ?? details.people.fromFile;
  const peopleSource = details.people.edited === null ? "files" : "edited";
  const samePeople =
    people.length === overview.creators.length &&
    overview.creators.every(({ name, roles }) =>
      people.some(
        (person) => person.name === name && sameRoles(person.roles, roles),
      ),
    );

  return {
    title: title === overview.title ? titleSource : null,
    year: year !== null && year.fromFile === overview.year ? year.source : null,
    creators: samePeople && people.length > 0 ? peopleSource : null,
  };
}
