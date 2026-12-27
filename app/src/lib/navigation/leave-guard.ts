import { SvelteSet } from "svelte/reactivity";

const guards = new SvelteSet<() => boolean>();

/** Says beforehand that Back may leave what is shown where it is, as unsaved changes or work under way do, since Android is answered before the page finds out. */
export function guardLeaving(isGuarding: () => boolean): () => void {
  guards.add(isGuarding);
  return () => {
    guards.delete(isGuarding);
  };
}

export function isLeavingGuarded(): boolean {
  return [...guards].some((isGuarding) => isGuarding());
}
