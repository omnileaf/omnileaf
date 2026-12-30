import type { RoleWord } from "./creator-role.ts";

/** The person being added, held outside the fields, which a window that crosses a width draws anew. */
export class AddingPerson {
  isOpen = $state(false);
  name = $state("");
  word = $state<RoleWord | "">("");
  button = $state<HTMLElement>();

  open(): void {
    this.isOpen = true;
  }

  close(): void {
    this.isOpen = false;
    this.name = "";
    this.word = "";
  }
}
