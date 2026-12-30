import { onDestroy } from "svelte";

import { keepsPhoneForm, pagesInPhoneForm } from "./breakpoints";

function markRoot(): void {
  document.documentElement.toggleAttribute("data-phone-form", keepsPhoneForm());
}

/** Keeps an iPhone in the phone's form, in the script and through a mark on the root in the stylesheet, while the page calling this is open. */
export function holdPhoneForm(): void {
  const page = Symbol("page");
  pagesInPhoneForm.add(page);
  $effect.pre(markRoot);
  onDestroy(() => {
    pagesInPhoneForm.delete(page);
    markRoot();
  });
}
