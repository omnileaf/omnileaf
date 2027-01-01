import { redirect } from "@sveltejs/kit";

import { resolve } from "$app/paths";
import type { ResolvedPathname } from "$app/types";
import { boldTextChoice } from "#lib/accessibility/bold-text-choice.svelte.ts";
import { solidReaderBars } from "#lib/accessibility/solid-reader-bars.svelte.ts";
import { textSizeChoice } from "#lib/accessibility/text-size-choice.svelte.ts";
import { touchChoices } from "#lib/accessibility/touch-choices.svelte.ts";
import { rememberLockWords } from "#lib/app-lock/app-lock.ts";
import {
  type ColoursChoice,
  coloursSettingForDocument,
} from "#lib/appearance/colours.svelte.ts";
import {
  followWallpaperColours,
  type WallpaperResolution,
} from "#lib/appearance/wallpaper-colours.ts";
import { assertNever } from "#lib/assert-never.ts";
import {
  FIRST_LAUNCH_ROUTE,
  needsFirstLaunch,
} from "#lib/first-launch/gate.ts";
import {
  type Opening,
  openingPage,
  opensOnSettingForDocument,
} from "#lib/general/opens-on.svelte.ts";
import { androidArtwork } from "#lib/icons/android-artwork.ts";
import { commands, type Platform } from "#lib/ipc/bindings.ts";
import { savedRoute } from "#lib/navigation/restored-route.ts";
import { followCorePlatform } from "#lib/page/platform.ts";
import { followSystemBoldText } from "#lib/page/system-bold-text.ts";
import { followSystemContrast } from "#lib/page/system-contrast.ts";
import { followSystemFontScale } from "#lib/page/system-font-scale.ts";
import { followSystemReducedMotion } from "#lib/page/system-reduced-motion.ts";
import { followSystemReducedTransparency } from "#lib/page/system-reduced-transparency.ts";
import { followSystemTextSize } from "#lib/page/system-text-size.ts";

import type { LayoutLoad } from "./$types";

export const ssr = false;

interface StartingColours {
  readonly androidColours?: {
    readonly choice: ColoursChoice;
    readonly resolution: WallpaperResolution | undefined;
  };
}

async function startingAndroidColours(
  platform: Platform,
): Promise<StartingColours> {
  if (platform !== "android") {
    return {};
  }
  const { choice } = coloursSettingForDocument();
  return {
    androidColours: {
      choice,
      resolution: await followWallpaperColours(platform, choice),
    },
  };
}

type OpeningInPlace = Exclude<Opening, { kind: "opensOn" }>;

function pageToRestoreFor(
  opening: OpeningInPlace,
): ResolvedPathname | undefined {
  switch (opening.kind) {
    case "stays":
      return undefined;
    case "restores":
      return opening.page;
    default:
      return assertNever(opening);
  }
}

export const load: LayoutLoad = async ({ url, untrack }) => {
  const [appInfo, libraryProblem] = await Promise.all([
    commands.appInfo(),
    commands.libraryProblem(),
  ]);
  followCorePlatform(appInfo.platform);
  const startingColours = startingAndroidColours(appInfo.platform);
  androidArtwork.fetchFor(appInfo.platform);
  followSystemTextSize(appInfo.platform);
  followSystemContrast(appInfo.platform);
  textSizeChoice.markDocument();
  boldTextChoice.markDocument();
  void followSystemBoldText(appInfo.platform);
  void followSystemReducedMotion(appInfo.platform);
  void followSystemReducedTransparency(appInfo.platform);
  void followSystemFontScale(appInfo.platform);
  touchChoices.markDocument();
  solidReaderBars.markDocument();
  void rememberLockWords();
  if (libraryProblem !== null) {
    return {
      appInfo,
      ...(await startingColours),
      libraryProblem,
      homeArrival: null,
      isFirstLaunch: false,
      pageToRestore: undefined,
    };
  }
  const [homeArrival, firstLaunchFinished] = await Promise.all([
    commands.homeArrival(),
    commands.firstLaunchFinished(),
  ]);
  const isFirstLaunch = needsFirstLaunch(firstLaunchFinished);
  if (
    isFirstLaunch &&
    untrack(() => url.pathname) !== resolve(FIRST_LAUNCH_ROUTE)
  ) {
    redirect(307, resolve(FIRST_LAUNCH_ROUTE));
  }
  const opensTheApp =
    !isFirstLaunch && untrack(() => url.pathname) === resolve("/(app)");
  if (!opensTheApp) {
    return {
      appInfo,
      ...(await startingColours),
      libraryProblem,
      homeArrival,
      isFirstLaunch,
      pageToRestore: undefined,
    };
  }
  const opening = await openingPage(
    opensOnSettingForDocument().choice,
    await savedRoute(appInfo.platform),
  );
  if (opening.kind === "opensOn") {
    redirect(307, opening.page);
  }
  return {
    appInfo,
    ...(await startingColours),
    libraryProblem,
    homeArrival,
    isFirstLaunch,
    pageToRestore: pageToRestoreFor(opening),
  };
};
