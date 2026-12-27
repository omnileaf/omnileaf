import { onceScrollRests } from "./scroll-rest";

type LayOutPlainly = (scroller: Element) => Promise<void>;

const TAKES_OVER = ["touchstart", "pointerdown", "wheel", "keydown"] as const;

const headedForTheTop = new WeakMap<Element, () => void>();
const lists = new Set<LayOutPlainly>();

/** Asks a list, before the page glides to its top, to undo what it did to keep its rows in place, since any scrolling it does later would stop the page short. */
export function beforeGliding(layOutPlainly: LayOutPlainly): () => void {
  lists.add(layOutPlainly);
  return () => {
    lists.delete(layOutPlainly);
  };
}

/** Whether the app itself is taking the page to its top, where rows need no holding in place. */
export function isHeadedForTheTop(scroller: Element): boolean {
  return headedForTheTop.has(scroller);
}

/** Takes the page to the top, and on from where it comes to rest on the way, since the browser stops it at the new end of a list that got shorter than that. */
function headForTheTop(scroller: Element, behavior: ScrollBehavior): void {
  headedForTheTop.get(scroller)?.();
  let setOffFrom = scroller.scrollTop;
  let stopWaiting: () => void;
  const arrive = (): void => {
    stopWaiting();
    headedForTheTop.delete(scroller);
    for (const input of TAKES_OVER) {
      scroller.removeEventListener(input, arrive);
    }
  };
  const goUp = (): void => {
    stopWaiting = onceScrollRests(() => {
      const isStoppedShort =
        scroller.scrollTop > 0 && scroller.scrollTop < setOffFrom;
      if (isStoppedShort) {
        setOffFrom = scroller.scrollTop;
        goUp();
      } else {
        arrive();
      }
    });
    scroller.scrollTo({ top: 0, behavior });
  };
  for (const input of TAKES_OVER) {
    scroller.addEventListener(input, arrive, { passive: true });
  }
  headedForTheTop.set(scroller, arrive);
  goUp();
}

export function jumpToTop(scroller: Element): void {
  headForTheTop(scroller, "auto");
}

export async function glideToTop(scroller: Element): Promise<void> {
  await Promise.all([...lists].map((layOutPlainly) => layOutPlainly(scroller)));
  headForTheTop(scroller, "smooth");
}
