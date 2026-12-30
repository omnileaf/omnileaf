import { SvelteSet } from "svelte/reactivity";

import { touchResponse } from "#lib/haptics/touch-response.ts";

export class Selection<Id> {
  isSelecting = $state(false);

  readonly #picked = new SvelteSet<Id>();
  #anchor: Id | undefined;
  #round = 0;

  /** Changes each time what was picked is thrown away, so a late answer can tell it belongs to an earlier choice. */
  get round(): number {
    return this.#round;
  }

  get count(): number {
    return this.#picked.size;
  }

  has(item: Id): boolean {
    return this.#picked.has(item);
  }

  hasAll(listed: readonly Id[]): boolean {
    return listed.length > 0 && listed.every((item) => this.#picked.has(item));
  }

  #enter(): void {
    if (!this.isSelecting) {
      this.isSelecting = true;
      touchResponse()("selection");
    }
  }

  begin(item?: Id): void {
    this.#enter();
    if (item !== undefined) {
      this.toggle(item);
    }
  }

  chooseOnly(item: Id): void {
    this.#enter();
    this.#throwAway();
    this.#picked.add(item);
    this.#anchor = item;
  }

  toggle(item: Id): void {
    if (!this.#picked.delete(item)) {
      this.#picked.add(item);
    }
    this.#anchor = item;
  }

  extendTo(item: Id, listed: readonly Id[]): void {
    const end = listed.indexOf(item);
    if (end === -1) {
      return;
    }
    const anchor =
      this.#anchor === undefined ? -1 : listed.indexOf(this.#anchor);
    const start = anchor === -1 ? end : anchor;
    const [first, last] = start <= end ? [start, end] : [end, start];
    this.pickAll(listed.slice(first, last + 1));
    this.#anchor = item;
  }

  pickAll(listed: readonly Id[]): void {
    for (const item of listed) {
      this.#picked.add(item);
    }
  }

  invert(listed: readonly Id[]): void {
    for (const item of listed) {
      if (!this.#picked.delete(item)) {
        this.#picked.add(item);
      }
    }
  }

  pickOnly(listed: readonly Id[], kept: readonly Id[] = []): void {
    this.#throwAway();
    this.pickAll(kept);
    this.pickAll(listed);
  }

  /** Leaves picked what the list does not show now. */
  unpickAll(listed: readonly Id[]): void {
    for (const item of listed) {
      this.#picked.delete(item);
    }
    this.#round += 1;
  }

  /** Every item picked, in the order it was picked, whether the list shows it now or not. */
  get picked(): Id[] {
    return [...this.#picked];
  }

  /** Takes out what is no longer there, and answers whether that leaves no picking to go on with. */
  dropGone(gone: readonly Id[]): boolean {
    const dropped = gone.filter((item) => this.#picked.delete(item));
    return this.count === 0 && (dropped.length > 0 || !this.isSelecting);
  }

  end(): void {
    this.isSelecting = false;
    this.#throwAway();
    this.#anchor = undefined;
  }

  #throwAway(): void {
    this.#picked.clear();
    this.#round += 1;
  }
}
