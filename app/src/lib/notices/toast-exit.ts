import { tick } from "svelte";

const LEAVING = "[data-sonner-toast][data-removed='true']";

/** Settles once every toast on its way out of `region` has gone: its motion played out, or cut short as the toast left the page. */
export async function untilToastsGone(
  region: HTMLElement | undefined,
): Promise<void> {
  await tick();
  const motions = [...(region?.querySelectorAll(LEAVING) ?? [])].flatMap(
    (toast) => toast.getAnimations(),
  );
  await Promise.allSettled(motions.map((motion) => motion.finished));
}
