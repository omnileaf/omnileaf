<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";

  import {
    Alert,
    AlertActions,
    AlertButton,
    AlertDescription,
    AlertTitle,
  } from "#lib/components/ui/alert/index.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { ALERT_TEXT_BUTTON } from "#lib/library/missing-folder-card.ts";
  import { m } from "#lib/paraglide/messages.js";

  let {
    title,
    body,
    isFinal,
    onFind,
    onCheckAgain,
  }: {
    title: string;
    body: string;
    /** Whether the words stay as they are; a screen reader would say words that change twice. */
    isFinal: boolean;
    onFind: () => void;
    onCheckAgain?: (() => void) | undefined;
  } = $props();

  const android = new AndroidPhone();
  const ANDROID_PHONE_CARD =
    "android:max-medium:mx-lg android:max-medium:mbe-sm";
</script>

<Alert
  role={android.isOn && isFinal ? "status" : undefined}
  tone="warning"
  icon={TriangleAlert}
  iconName="triangle-alert"
  class={["rounded-card", ANDROID_PHONE_CARD]}
>
  <AlertTitle>{title}</AlertTitle>
  <AlertDescription>{body}</AlertDescription>
  <AlertActions
    class="col-span-2 -ms-md android:max-medium:col-2 android:max-medium:mbs-xs"
  >
    <AlertButton emphasis="quiet" class={ALERT_TEXT_BUTTON} onclick={onFind}>
      {m.missing_find_folder()}
    </AlertButton>
    {#if onCheckAgain !== undefined}
      <AlertButton
        emphasis="quiet"
        class={ALERT_TEXT_BUTTON}
        onclick={onCheckAgain}
      >
        {m.series_check_again()}
      </AlertButton>
    {/if}
  </AlertActions>
</Alert>
