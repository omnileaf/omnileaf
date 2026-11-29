export interface SheetSwitchRowLook {
  readonly row: string;
  readonly rowWithLine: string;
  readonly words: string;
  readonly label: string;
  readonly line: string;
  readonly disabledRow: string;
  readonly disabledWords: string;
  readonly alignsThreeLines: boolean;
}

export const TODAYS_SWITCH_ROW: SheetSwitchRowLook = {
  row: "flex items-center gap-md py-setting-grid-pad text-start min-block-setting-grid-row focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
  rowWithLine: "",
  words: "flex flex-1 flex-col gap-2xs min-inline-none",
  label: "text-small font-medium",
  line: "text-caption text-muted",
  disabledRow: "text-muted",
  disabledWords: "",
  alignsThreeLines: false,
};
