import { redirect } from "@sveltejs/kit";

import { resolve } from "$app/paths";
import { commands, type Platform } from "#lib/ipc/bindings.ts";
import { SECTION_ROUTE_IDS } from "#lib/navigation/sections.ts";

import type { PageLoad } from "./$types";

/** Whether a backup was restored before the app was closed during the first launch, which so far only Android offers. */
async function isRestored(platform: Platform): Promise<boolean> {
  if (platform !== "android") {
    return false;
  }
  const folders = await commands.foldersToLink();
  return folders.status === "ok" && folders.data.restored;
}

export const load: PageLoad = async ({ parent }) => {
  const { appInfo, isFirstLaunch } = await parent();
  if (!isFirstLaunch) {
    redirect(307, resolve(SECTION_ROUTE_IDS.library));
  }
  return {
    foundLibrary: await commands.foundLibrary(),
    isRestored: await isRestored(appInfo.platform),
  };
};
