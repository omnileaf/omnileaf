import {
  CONTENT_DIALOG_PAGE,
  CONTENT_DIALOG_PANEL,
} from "#lib/components/ui/dialog/alert-look.ts";

export interface PanelExportLook {
  readonly isPage: boolean;
  readonly surface: string;
  readonly picture: string;
  readonly pictureRoom: string;
  readonly outline: string;
  readonly corner: string;
}

const DIALOG: PanelExportLook = {
  isPage: false,
  surface: `${CONTENT_DIALOG_PANEL} overflow-y-auto`,
  picture: "flex-none block-reader-crop",
  pictureRoom: "var(--spacing-reader-crop)",
  outline: "outline-on-accent",
  corner: "rounded-control border-2 border-foreground bg-background",
};

const PAGE: PanelExportLook = {
  isPage: true,
  surface: CONTENT_DIALOG_PAGE,
  picture: "mx-lg flex-1 @container-size min-block-reader-crop",
  pictureRoom: "100cqb",
  outline: "outline-accent",
  corner: "rounded-android-xs bg-accent",
};

export function panelExportLook(fillsTheScreen: boolean): PanelExportLook {
  return fillsTheScreen ? PAGE : DIALOG;
}
