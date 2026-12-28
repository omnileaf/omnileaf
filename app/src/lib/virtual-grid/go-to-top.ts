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

/** Leaves the page where the app itself takes it next, as going on to the top later would undo that. */
export function giveUpTheTop(scroller: Element): void {
  headedForTheTop.get(scroller)?.();
}

/** Takes the page to the top, at once from where it comes to rest in a list that got shorter on the way, since the browser stops it at the new end. */
function headForTheTop(scroller: Element, behavior: ScrollBehavior): void {
  giveUpTheTop(scroller);
  const heightAtFirst = scroller.scrollHeight;
  let stopWaiting = onceScrollRests(() => {
    if (scroller.scrollTop > 0 && scroller.scrollHeight < heightAtFirst) {
      stopWaiting = onceScrollRests(arrive);
      scroller.scrollTo({ top: 0 });
    } else {
      arrive();
    }
  });
  function arrive(): void {
    stopWaiting();
    headedForTheTop.delete(scroller);
    for (const input of TAKES_OVER) {
      scroller.removeEventListener(input, arrive);
    }
  }
  for (const input of TAKES_OVER) {
    scroller.addEventListener(input, arrive, { passive: true });
  }
  headedForTheTop.set(scroller, arrive);
  scroller.scrollTo({ top: 0, behavior });
}

export function jumpToTop(scroller: Element): void {
  headForTheTop(scroller, "auto");
}

export async function glideToTop(scroller: Element): Promise<void> {
  await Promise.all([...lists].map((layOutPlainly) => layOutPlainly(scroller)));
  headForTheTop(scroller, "smooth");
}
