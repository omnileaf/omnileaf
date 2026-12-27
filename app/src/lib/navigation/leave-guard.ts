let guards: readonly (() => boolean)[] = [];

/** Says beforehand that Back may leave what is shown where it is, as unsaved changes or work under way do, since Android is answered before the page finds out. */
export function guardLeaving(isGuarding: () => boolean): () => void {
  guards = [...guards, isGuarding];
  return () => {
    guards = guards.filter((guard) => guard !== isGuarding);
  };
}

export function isLeavingGuarded(): boolean {
  return guards.some((isGuarding) => isGuarding());
}
