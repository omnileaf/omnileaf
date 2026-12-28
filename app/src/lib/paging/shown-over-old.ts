/** The items read again so far, over the old ones that come after the last of them, so whatever has gone from between them goes too. */
export function shownOverOld<Item>(
  fresh: readonly Item[],
  old: readonly Item[],
  keyOf: (item: Item) => unknown,
): readonly Item[] {
  const freshKeys = new Set(fresh.map(keyOf));
  const readTo = old.findLastIndex((item) => freshKeys.has(keyOf(item)));
  return [...fresh, ...old.slice(readTo + 1)];
}
