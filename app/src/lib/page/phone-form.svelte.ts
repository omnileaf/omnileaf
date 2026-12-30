import { onDestroy } from "svelte";

import {
  keepsPhoneForm,
  pagesInPhoneForm,
  pagesInUprightForm,
} from "./breakpoints";
import type { PhonePlatform } from "./platform";

const PAGES = {
  android: pagesInUprightForm,
  ios: pagesInPhoneForm,
} satisfies Record<PhonePlatform, Set<symbol>>;

function markRoot(): void {
  document.documentElement.toggleAttribute("data-phone-form", keepsPhoneForm());
}

/** Keeps an iPhone, or an upright Android tablet, in the phone's form, in the script and through a mark on the root in the stylesheet, while the page calling this is open. */
export function holdPhoneForm(platform: PhonePlatform = "ios"): void {
  const page = Symbol("page");
  const pages = PAGES[platform];
  pages.add(page);
  $effect.pre(markRoot);
  onDestroy(() => {
    pages.delete(page);
    markRoot();
  });
}
