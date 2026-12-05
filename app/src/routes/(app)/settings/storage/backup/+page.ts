import { redirect } from "@sveltejs/kit";

import { resolve } from "$app/paths";

import type { PageLoad } from "./$types";

export const load: PageLoad = async ({ parent }) => {
  const { appInfo } = await parent();
  if (appInfo.platform !== "android") {
    redirect(307, resolve("/(app)/settings/storage"));
  }
};
