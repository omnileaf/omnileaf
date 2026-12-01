import { readAppLock } from "#lib/app-lock/app-lock.ts";
import { linkedFolderCount } from "#lib/permissions/permissions.ts";

import type { PageLoad } from "./$types";

export const load: PageLoad = async () => {
  const [folderCount, appLock] = await Promise.all([
    linkedFolderCount(),
    readAppLock(),
  ]);
  if (appLock.kind === "failed") {
    reportError(appLock.error);
  }
  return { folderCount, appLock };
};
