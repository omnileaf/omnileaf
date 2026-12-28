import type {
  CheckedForUpdates,
  LastSeen,
  NewerRelease,
  NotificationAccess,
  UpdateNotices,
  UpdateNoticeTurning,
  UpdateStatus,
  VersionNotes,
  WhatsNew,
  WhatsNewNotice,
} from "#lib/ipc/bindings.ts";

export const UPDATE_KINDS = [
  "none",
  "available",
  "notify",
  "updated",
  "store-updated",
] as const;

export type UpdateKind = (typeof UPDATE_KINDS)[number];

const FIRST_VERSION = "0.1.0";
const NEWER_VERSION = "0.2.0";

const NEWER: NewerRelease = {
  version: NEWER_VERSION,
  headline: "Series pages show Volumes, Chapters and Specials as tabs",
  releasePage: "https://example.org/omnileaf/releases/0.2.0",
  notice: "shown",
};

const FIRST_NOTES: VersionNotes = {
  version: FIRST_VERSION,
  entries: [{ kind: "feat", summary: "The first release" }],
};

const PATCH_NOTES: VersionNotes = {
  version: "0.1.1",
  entries: [{ kind: "fix", summary: "Pages open a little sooner" }],
};

const NEWER_NOTES: VersionNotes = {
  version: NEWER_VERSION,
  entries: [
    {
      kind: "feat",
      summary: "Series pages show Volumes, Chapters and Specials as tabs",
    },
    {
      kind: "feat",
      summary: "Quick open opens like a search on tablets with a keyboard",
    },
    { kind: "feat", summary: "Search remembers the filters you used last" },
    { kind: "fix", summary: "Back closes an open sheet on Android" },
    {
      kind: "fix",
      summary: "Covers no longer flicker while a large library loads",
    },
  ],
};

const NOTES: Record<UpdateKind, WhatsNew> = {
  none: { installed: null, earlier: [] },
  available: { installed: FIRST_NOTES, earlier: [] },
  notify: { installed: FIRST_NOTES, earlier: [] },
  updated: { installed: NEWER_NOTES, earlier: [PATCH_NOTES, FIRST_NOTES] },
  "store-updated": {
    installed: NEWER_NOTES,
    earlier: [PATCH_NOTES, FIRST_NOTES],
  },
};

const INSTALLED_VERSIONS = {
  none: FIRST_VERSION,
  available: FIRST_VERSION,
  notify: FIRST_VERSION,
  updated: NEWER_VERSION,
  "store-updated": NEWER_VERSION,
} as const satisfies Record<UpdateKind, string>;

/** What a build that checks for updates answers, kept for as long as the page is open. */
export interface SampleUpdates {
  readonly version: string;
  readonly checks: boolean;
  readonly status: () => UpdateStatus;
  readonly checked: () => CheckedForUpdates;
  readonly setAutomatic: (isOn: boolean) => UpdateStatus;
  readonly settle: (notice: "snoozed" | "skipped") => UpdateStatus;
  readonly notices: () => UpdateNotices;
  readonly access: () => NotificationAccess;
  readonly allow: () => NotificationAccess;
  readonly turnNoticesOn: () => UpdateNoticeTurning;
  readonly turnNoticesOff: () => null;
  readonly whatsNew: () => WhatsNew;
  readonly whatsNewNotice: (lastSeen: LastSeen) => WhatsNewNotice;
}

/** Only the installed notes a person has not read yet are offered as a sheet; a version already seen, or a build that was never updated, offers none. */
function noticeFor(kind: UpdateKind, lastSeen: LastSeen): WhatsNewNotice {
  if (INSTALLED_VERSIONS[kind] !== NEWER_VERSION) {
    return { kind: "nothing" };
  }
  switch (lastSeen.kind) {
    case "firstInstall":
      return { kind: "record" };
    case "notRecorded":
      return { kind: "show", notes: NEWER_NOTES };
    case "version":
      return lastSeen.version === NEWER_VERSION
        ? { kind: "nothing" }
        : { kind: "show", notes: NEWER_NOTES };
  }
}

export function sampleUpdates(kind: UpdateKind): SampleUpdates {
  let isAutomatic = kind === "notify";
  let areNoticesOn = kind === "notify";
  let notice: NewerRelease["notice"] = "shown";
  let access: NotificationAccess = kind === "notify" ? "allowed" : "notAsked";
  const status = (): UpdateStatus => ({
    isAutomatic,
    release:
      INSTALLED_VERSIONS[kind] === NEWER_VERSION
        ? { kind: "upToDate" }
        : { kind: "newer", ...NEWER, notice },
  });
  return {
    version: INSTALLED_VERSIONS[kind],
    checks: kind !== "none" && kind !== "store-updated",
    status,
    checked: () => ({
      outcome:
        INSTALLED_VERSIONS[kind] === NEWER_VERSION ? "upToDate" : "available",
      status: status(),
    }),
    setAutomatic: (isOn) => {
      isAutomatic = isOn;
      return status();
    },
    settle: (settled) => {
      notice = settled;
      return status();
    },
    notices: () => ({ isOn: areNoticesOn, canShow: true }),
    access: () => access,
    allow: () => {
      access = "allowed";
      return access;
    },
    turnNoticesOn: () => {
      areNoticesOn = true;
      access = "allowed";
      return "turnedOn";
    },
    turnNoticesOff: () => {
      areNoticesOn = false;
      return null;
    },
    whatsNew: () => NOTES[kind],
    whatsNewNotice: (lastSeen) => noticeFor(kind, lastSeen),
  };
}
