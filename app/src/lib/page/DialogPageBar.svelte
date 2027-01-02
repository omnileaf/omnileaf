<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { currentPlatform } from "./platform.ts";
  import {
    ANDROID_BAR_TITLE_INSET,
    ANDROID_PHONE_BACK_PRESS,
    ANDROID_TOP_APP_BAR,
    backIcon,
    NATIVE_TOP_BAR,
    UNDER_ANDROID_TOP_APP_BAR,
  } from "./top-bar.ts";

  let {
    title,
    subtitle,
    onBack,
    heading = $bindable(null),
    class: className,
  }: {
    title: string;
    subtitle?: string | undefined;
    onBack: () => void;
    heading?: HTMLHeadingElement | null;
    class?: string | undefined;
  } = $props();

  const ARROW_SIZE = 24;
</script>

{#if currentPlatform() === "ios"}
  <div
    class={[
      "sticky inset-bs-none z-series-bar grid flex-none grid-cols-sheet-header items-center gap-sm bg-background px-lg pbs-panel-page-top",
      className,
    ]}
  >
    <Button
      type="button"
      look="bar-button"
      iconOnly
      label={m.reader_back()}
      onclick={onBack}
    >
      <Icon name={backIcon("ios")} class="shrink-0 rtl:-scale-x-100" />
    </Button>
    <DialogTitle
      bind:ref={heading}
      tabindex={-1}
      class={[
        "text-center text-balance wrap-anywhere outline-none",
        NATIVE_TOP_BAR.barTitle,
      ]}
    >
      {title}
    </DialogTitle>
  </div>
{:else}
  <div
    class={[
      ANDROID_TOP_APP_BAR,
      "sticky inset-bs-none z-series-bar flex flex-none items-center bg-background ps-xs",
      className,
    ]}
  >
    <Tooltip label={m.reader_back()} {...UNDER_ANDROID_TOP_APP_BAR}>
      {#snippet child({ props })}
        <Button
          {...props}
          type="button"
          variant="plain"
          iconOnly
          label={m.reader_back()}
          class={[
            "mx-xs shrink-0 text-native-on-top-bar",
            ANDROID_PHONE_BACK_PRESS,
          ]}
          onclick={onBack}
        >
          <Icon name="arrow-left" size={ARROW_SIZE} class="rtl:-scale-x-100" />
        </Button>
      {/snippet}
    </Tooltip>
    <DialogTitle
      bind:ref={heading}
      tabindex={-1}
      class={[
        "flex-1 py-xs wrap-anywhere outline-none min-inline-none",
        ANDROID_BAR_TITLE_INSET,
        NATIVE_TOP_BAR.barTitle,
      ]}
    >
      {title}
      {#if subtitle !== undefined}
        <span class={NATIVE_TOP_BAR.barSubtitle}>{subtitle}</span>
      {/if}
    </DialogTitle>
  </div>
{/if}
