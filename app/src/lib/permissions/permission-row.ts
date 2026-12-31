import type { IconName } from "#lib/icons/names.ts";
import type { Glyph } from "#lib/page/glyph.ts";
import { m } from "#lib/paraglide/messages.js";

import type { PermissionState } from "./permissions.ts";

export interface PermissionRow {
  readonly icon: Glyph;
  readonly iconName: IconName;
  readonly label: string;
  readonly description: string | undefined;
  readonly state: PermissionState | undefined;
}

export const STATE_LABELS = {
  allowed: m.permissions_allowed,
  notAsked: m.permissions_not_asked,
  notAllowed: m.permissions_not_allowed,
} satisfies Record<PermissionState, () => string>;
