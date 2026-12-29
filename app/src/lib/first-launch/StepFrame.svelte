<script lang="ts">
  import { ArrowLeft, ChevronLeft } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import { cn } from "#lib/components/cn.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { makesToastRoom } from "#lib/notices/toast-room.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { EXPANDED_QUERY } from "#lib/page/breakpoints.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { backIcon, NATIVE_TOP_BAR } from "#lib/page/top-bar.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { usesSetupPages } from "./setup-pages.ts";
  import { STEP_TOAST_ROOM } from "./step-notice-place.ts";
  import StepButton from "./StepButton.svelte";
  import StepProgress from "./StepProgress.svelte";
  import { type FirstLaunchStep, numberOf } from "./steps";

  const BACK_ICON_SIZE = 24;
  const SETUP_BACK_ICON_SIZE = 16;
  const PANE_COLUMN = "mx-auto inline-full max-inline-first-launch-column";
  const PANE_LOOK = {
    header: "gap-md pe-xs",
    back: "",
    body: PANE_COLUMN,
    bodyWithoutTopBar: "pbs-first-launch-open-top",
    footer: `${PANE_COLUMN} pbe-page-bottom`,
    actions: "gap-sm",
  };
  const CARD_LOOK = {
    header:
      "gap-sm expanded:px-step-dialog-inline expanded:pbs-step-dialog-block expanded:pbe-none expanded:min-block-none",
    back: "expanded:hidden",
    body: "expanded:flex-none expanded:px-step-dialog-inline expanded:pbs-xl expanded:pbe-xl",
    bodyWithoutTopBar: "pbs-step-open-top expanded:pbs-step-dialog-block",
    footer:
      "pbe-sheet-bottom expanded:flex-row expanded:items-center expanded:gap-sm expanded:px-step-dialog-inline expanded:pbe-step-dialog-block",
    actions:
      "gap-step-actions expanded:ms-auto expanded:flex-row-reverse expanded:items-center expanded:gap-sm",
  };

  type FrameTop =
    { step: FirstLaunchStep; title?: never } | { title: string; step?: never };

  let {
    step,
    title,
    isCounted = true,
    onBack,
    children,
    actions,
  }: FrameTop & {
    isCounted?: boolean;
    onBack?: () => void;
    children: Snippet;
    actions?: Snippet;
  } = $props();

  const position = $derived(
    step === undefined || !isCounted ? undefined : numberOf(step),
  );
  const platform = currentPlatform();
  const isAndroid = platform === "android";
  const look = isAndroid ? PANE_LOOK : CARD_LOOK;
  const iosPhone = new IosPhone();
  const textScale = new TextScale();
  const isExpanded = new MediaQuery(EXPANDED_QUERY);
  const isDialog = $derived(!isAndroid && isExpanded.current);
  const isSetupPage = usesSetupPages(platform);
  const hasTopBar = $derived(
    title !== undefined || position !== undefined || onBack !== undefined,
  );
  const hasFooter = $derived(
    actions !== undefined || (onBack !== undefined && isDialog),
  );
</script>

{#snippet barTitle(text: string)}
  <h1 tabindex="-1" class={["min-inline-none", NATIVE_TOP_BAR.barTitle]}>
    {text}
  </h1>
{/snippet}

{#if isSetupPage}
  {#if hasTopBar}
    <header
      class="flex shrink-0 items-center gap-md ps-sm pe-lg pbs-sm min-block-setup-top"
    >
      {#if onBack !== undefined}
        <Button
          type="button"
          variant="plain"
          iconOnly
          label={m.first_launch_back()}
          onclick={onBack}
        >
          <ArrowLeft size={SETUP_BACK_ICON_SIZE} aria-hidden="true" />
        </Button>
      {/if}
      {#if title !== undefined}
        {@render barTitle(title)}
      {:else if position !== undefined}
        <div class="ms-auto">
          <StepProgress {position} />
        </div>
      {/if}
    </header>
  {/if}
  <div
    class={[
      "flex flex-1 justify-center overflow-y-auto px-xl pbe-xl",
      hasTopBar ? "pbs-sm" : "pbs-setup-first-top",
    ]}
  >
    <div
      data-step-body={step === "ready" ? undefined : ""}
      class="flex flex-col gap-xl inline-full max-inline-setup-column"
    >
      {@render children()}
    </div>
  </div>
  {#if actions !== undefined}
    <footer
      {@attach makesToastRoom(STEP_TOAST_ROOM)}
      class="flex shrink-0 flex-row-reverse flex-wrap justify-start gap-sm border-bs border-border px-xl py-lg"
    >
      {@render actions()}
    </footer>
  {/if}
{:else if iosPhone.isOn}
  {#if hasTopBar}
    <header
      class={[
        "flex shrink-0 items-center px-lg text-center *:last:flex-1",
        onBack !== undefined && "pe-first-launch-bar-end",
      ]}
    >
      {#if onBack !== undefined}
        <Button
          type="button"
          look="header-control"
          iconOnly
          label={m.first_launch_back()}
          onclick={onBack}
        >
          <Icon name={backIcon("ios")} class="rtl:-scale-x-100" />
        </Button>
      {/if}
      {#if title !== undefined}
        {@render barTitle(title)}
      {:else if position !== undefined}
        <StepProgress {position} />
      {/if}
    </header>
  {/if}
  <div
    data-step-body={step === "ready" ? undefined : ""}
    data-ground={step === "welcome" ? undefined : "grouped"}
    class={[
      "flex flex-1 flex-col gap-xl px-lg",
      hasTopBar
        ? "pbs-sm"
        : step === "welcome"
          ? "pbs-first-launch-open-top"
          : "pbs-2xl",
      hasFooter ? "pbe-lg" : "pbe-sheet-bottom",
    ]}
  >
    {@render children()}
  </div>
  {#if actions !== undefined}
    <footer
      {@attach makesToastRoom(STEP_TOAST_ROOM)}
      class={[
        "flex flex-col gap-xs px-2xl pbs-xl pbe-sheet-bottom first-launch-foot",
        !textScale.isLarge && "sticky inset-be-none",
      ]}
    >
      {@render actions()}
    </footer>
  {/if}
{:else}
  {#if hasTopBar}
    <header class={cn("flex items-center p-sm min-block-row", look.header)}>
      {#if onBack !== undefined}
        <button
          type="button"
          class={[
            "native-target flex shrink-0 items-center justify-center rounded-full transition-control min-block-touch-target min-inline-touch-target hover:bg-hover active:bg-pressed ios:gap-2xs ios:ps-2xs ios:pe-sm ios:text-accent android:block-native-button android:inline-native-button android:min-block-auto android:min-inline-auto",
            look.back,
          ]}
          onclick={onBack}
        >
          {#if isAndroid}
            <Icon
              name="arrow-left"
              size={BACK_ICON_SIZE}
              class="rtl:-scale-x-100"
            />
          {:else}
            <ArrowLeft
              size={BACK_ICON_SIZE}
              aria-hidden="true"
              class="rtl:-scale-x-100 ios:hidden"
            />
            <ChevronLeft
              size={BACK_ICON_SIZE}
              aria-hidden="true"
              class="hidden rtl:-scale-x-100 ios:block"
            />
          {/if}
          <span class="sr-only ios:not-sr-only">{m.first_launch_back()}</span>
        </button>
      {/if}
      {#if title !== undefined}
        {@render barTitle(title)}
      {:else if position !== undefined}
        <StepProgress {position} />
      {/if}
    </header>
  {/if}
  <div
    data-step-body={step === "ready" ? undefined : ""}
    class={cn(
      "flex flex-1 flex-col gap-lg px-xl pbs-sm",
      hasFooter ? "pbe-lg" : "pbe-sheet-bottom",
      look.body,
      !hasTopBar && look.bodyWithoutTopBar,
    )}
  >
    {@render children()}
  </div>
  {#if hasFooter}
    <footer
      {@attach !isDialog && makesToastRoom(STEP_TOAST_ROOM)}
      class={["flex flex-col gap-xs px-xl pbs-sm", look.footer]}
    >
      {#if onBack !== undefined && !isAndroid}
        <span class="hidden expanded:contents">
          <StepButton kind="outline" onclick={onBack}>
            {m.first_launch_back()}
          </StepButton>
        </span>
      {/if}
      {#if actions !== undefined}
        <div class={["flex flex-col", look.actions]}>
          {@render actions()}
        </div>
      {/if}
    </footer>
  {/if}
{/if}
