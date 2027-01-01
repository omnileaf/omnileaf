import { onDestroy } from "svelte";

import {
  keepsPhoneForm,
  pagesInPhoneForm,
  pagesInTurnedForm,
  pagesInUprightForm,
} from "./breakpoints";

const PAGES = {
  iphone: pagesInPhoneForm,
  uprightAndroidTablet: pagesInUprightForm,
  turnedAndroidPhone: pagesInTurnedForm,
} satisfies Record<string, Set<symbol>>;

function markRoot(): void {
  document.documentElement.toggleAttribute("data-phone-form", keepsPhoneForm());
}

/** Keeps an iPhone, an upright Android tablet or an Android phone on its side in the upright phone's form, in the script and through a mark on the root in the stylesheet, while the page calling this is open. */
export function holdPhoneForm(device: keyof typeof PAGES): void {
  const page = Symbol("page");
  const pages = PAGES[device];
  pages.add(page);
  $effect.pre(markRoot);
  onDestroy(() => {
    pages.delete(page);
    markRoot();
  });
}
