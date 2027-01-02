import { cn } from "#lib/components/cn.ts";
import { CARD_HEADING } from "#lib/settings/setting-row-look.ts";

export type NotesCardPlace = "page" | "dialog";

interface NotesCardLook {
  readonly headingTag: "h2" | "h3";
  readonly card: string;
  readonly heading: string;
  readonly note: string;
}

/** A card whose rows reach its edges, with a line between them. */
export const NOTES_CARD =
  "overflow-hidden rounded-card border border-border bg-card linux:border-0 linux:pbs-setting-card linux:shadow-card-rest";

export const NOTES_CARD_HEADING = cn(
  CARD_HEADING,
  "linux:pbs-md linux:pbe-sm linux:font-medium",
);

export const NOTES_CARD_LOOKS = {
  page: {
    headingTag: "h2",
    card: NOTES_CARD,
    heading: NOTES_CARD_HEADING,
    note: "px-lg linux:px-xl",
  },
  dialog: {
    headingTag: "h3",
    card: cn(
      NOTES_CARD,
      "shrink-0 linux:flex linux:flex-col linux:gap-md linux:p-lg",
    ),
    heading: cn(NOTES_CARD_HEADING, "linux:p-none"),
    note: "px-lg",
  },
} satisfies Record<NotesCardPlace, NotesCardLook>;
