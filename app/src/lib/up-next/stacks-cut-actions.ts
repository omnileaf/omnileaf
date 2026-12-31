import { laysOutAgain } from "#lib/notices/lays-out-again.ts";

const STACKED = "data-stacked";
const LABEL = "[data-action-label]";

function isCut(label: Element): boolean {
  return label.scrollWidth > label.clientWidth;
}

/** Puts a card's buttons one under the other when a name would be cut beside its neighbour. */
export const stacksCutActions = laysOutAgain((group) => {
  group.removeAttribute(STACKED);
  group.toggleAttribute(
    STACKED,
    Array.from(group.querySelectorAll(LABEL)).some(isCut),
  );
});
