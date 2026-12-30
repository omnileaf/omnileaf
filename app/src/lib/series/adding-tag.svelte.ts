/** The tag being typed, held outside its field, which a window that crosses a width draws anew. */
export class AddingTag {
  isOpen = $state(false);
  name = $state("");

  open(): void {
    this.isOpen = true;
  }

  close(): void {
    this.isOpen = false;
    this.name = "";
  }
}

/** Chromium says a field it is taking out of the page was left, while the field is still in the page. */
export async function isLeftByReader(field: HTMLElement): Promise<boolean> {
  await Promise.resolve();
  return field.isConnected;
}
