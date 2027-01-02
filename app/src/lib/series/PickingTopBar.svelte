<script lang="ts">
  import { Portal } from "bits-ui";
  import type { ComponentProps } from "svelte";

  import { fitsSheetTitle } from "#lib/components/ui/drawer/crowded-title.ts";
  import { fadesInOverTitle } from "#lib/navigation/bar-trade.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import { takePhoneForm } from "#lib/page/breakpoints.ts";
  import { marksPickingBar } from "#lib/page/page-marks.ts";
  import { spansItsPage } from "#lib/page/spans-its-page.ts";
  import { androidPickingBar, NATIVE_TOP_BAR } from "#lib/page/top-bar.ts";
  import { m } from "#lib/paraglide/messages.js";

  import BarControls from "./BarControls.svelte";
  import type { PhonePicking } from "./phone-picking";

  let {
    picking,
    count,
    countId,
    element = $bindable(),
    countElement = $bindable(null),
    ...controls
  }: Omit<ComponentProps<typeof BarControls>, "controls"> & {
    picking: PhonePicking;
    count: number;
    countId: string;
    element?: HTMLElement | undefined;
    countElement?: HTMLElement | null;
  } = $props();

  const phoneForm = takePhoneForm();
  const motion = new AndroidMotion("navigation");
  const fadesIn = fadesInOverTitle(() => motion.allowed);
</script>

<Portal to="main">
  <div
    bind:this={element}
    {...phoneForm}
    {@attach marksPickingBar}
    {@attach spansItsPage}
    {@attach fadesIn}
    {@attach picking.stacksCrowdedTitle && fitsSheetTitle}
    class={[picking.overTopBar, picking.isDocked && androidPickingBar()]}
  >
    <BarControls controls={picking.leading} {...controls} />
    <h2
      bind:this={countElement}
      id={countId}
      tabindex="-1"
      aria-live="polite"
      class={["flex-1 wrap-break-word", NATIVE_TOP_BAR.barTitle, picking.title]}
    >
      {m.series_selected_count({ count })}
    </h2>
    <BarControls controls={picking.trailing} {...controls} />
  </div>
</Portal>
