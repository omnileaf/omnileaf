import type { Attachment } from "svelte/attachments";
import { SvelteSet } from "svelte/reactivity";

const menus = new SvelteSet<Element>();
const modals = new SvelteSet<Element>();

function keepsIn(open: SvelteSet<Element>): Attachment<HTMLElement> {
  return (element) => {
    open.add(element);
    return () => {
      open.delete(element);
    };
  };
}

/** A menu on its way out already takes no taps, so it holds nothing back while it fades. */
export const countsAsOpenMenu: Attachment<HTMLElement> = (menu) => {
  const follow = (): void => {
    if (menu.dataset.state === "closed") {
      menus.delete(menu);
    } else {
      menus.add(menu);
    }
  };
  follow();
  const states = new MutationObserver(follow);
  states.observe(menu, { attributeFilter: ["data-state"] });
  return () => {
    states.disconnect();
    menus.delete(menu);
  };
};
export const countsAsOpenModal = keepsIn(modals);

export function isMenuOpen(): boolean {
  return menus.size > 0;
}

export function isModalOpen(): boolean {
  return modals.size > 0;
}
