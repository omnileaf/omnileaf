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

export const countsAsOpenMenu = keepsIn(menus);
export const countsAsOpenModal = keepsIn(modals);

export function isMenuOpen(): boolean {
  return menus.size > 0;
}

export function isModalOpen(): boolean {
  return modals.size > 0;
}
