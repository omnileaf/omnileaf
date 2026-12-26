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

function headForTheTop(scroller: Element): void {
  headedForTheTop.get(scroller)?.();
  const stopWaiting = onceScrollRests(() => {
    arrive();
  });
  const arrive = (): void => {
    stopWaiting();
    headedForTheTop.delete(scroller);
    for (const input of TAKES_OVER) {
      scroller.removeEventListener(input, arrive);
    }
  };
  for (const input of TAKES_OVER) {
    scroller.addEventListener(input, arrive, { passive: true });
  }
  headedForTheTop.set(scroller, arrive);
}

export function jumpToTop(scroller: Element): void {
  headForTheTop(scroller);
  scroller.scrollTo({ top: 0 });
}

export async function glideToTop(scroller: Element): Promise<void> {
  await Promise.all([...lists].map((layOutPlainly) => layOutPlainly(scroller)));
  headForTheTop(scroller);
  scroller.scrollTo({ top: 0, behavior: "smooth" });
}
