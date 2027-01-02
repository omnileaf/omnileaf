<script lang="ts">
  import { SquareCheck, X } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  import {
    CROWDED_TITLE,
    fitsSheetTitle,
    SHEET_HEAD,
  } from "#lib/components/ui/drawer/crowded-title.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import type { Platform } from "#lib/ipc/bindings.ts";
  import { fadesInOverTitle } from "#lib/navigation/bar-trade.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import { takePhoneForm, WindowWidth } from "#lib/page/breakpoints.ts";
  import { commandBarLook } from "#lib/page/command-bar-look.ts";
  import { marksPickingBar } from "#lib/page/page-marks.ts";
  import { isPhone, isPointer, usesCommandKey } from "#lib/page/platform.ts";
  import {
    ANDROID_BAR_TITLE_INSET,
    ANDROID_PINNED_BAR_PLACE,
    androidPickingBar,
    foldingBarLook,
    NATIVE_TOP_BAR,
  } from "#lib/page/top-bar.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { SelectionAction } from "./selection-actions.ts";
  import {
    SELECTION_REVEAL_LOOK,
    selectionReveal,
  } from "./selection-reveal.ts";

  interface BarButton {
    readonly look: string;
    readonly label: string;
    readonly icon: IconName;
    readonly onclick: () => void;
    readonly keys?: string;
  }

  const ICON_SIZE = 20;
  const ANDROID_BAR = `${ANDROID_PINNED_BAR_PLACE} gap-none bg-native-top-bar-scrolled px-xs`;
  const ANDROID_NAVIGATION_ICON = "mx-xs text-native-on-top-bar";
  const ANDROID_ACTION_ICON = "mx-xs text-muted";

  let {
    platform,
    count,
    onSelectAll,
    onInvert,
    onCancel,
    actions = [],
  }: {
    platform: Platform;
    count: number;
    onSelectAll: () => void;
    onInvert?: () => void;
    onCancel: () => void;
    actions?: readonly SelectionAction[];
  } = $props();

  /** A focused button taken away with its bar has Chromium lay the half-changed page out first, so it lets go of the focus it is about to lose. */
  function cancelFromTheBar(): void {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    onCancel();
  }

  const phoneForm = takePhoneForm();
  const reveal = selectionReveal();
  const motion = new AndroidMotion("navigation");
  const fadesIn = fadesInOverTitle(() => motion.allowed);
  const width = new WindowWidth();
  const onPhone = $derived(isPhone(platform, width.current));
  const onIosPhone = $derived(platform === "ios" && onPhone);
  const onIosTablet = $derived(platform === "ios" && !onPhone);
  const onAndroidPhone = $derived(platform === "android" && onPhone);
  const selectAll: Snippet = selectAllButton;
  const done: Snippet = doneButton;
  const bar = $derived(commandBarLook(platform));
  const selectAllKeys = $derived(
    usesCommandKey(platform) ? "Meta+A" : "Control+A",
  );
</script>

{#snippet selectAllButton()}
  <Button
    type="button"
    look="bar-button"
    aria-keyshortcuts={selectAllKeys}
    class="px-md whitespace-nowrap text-foreground inline-auto min-inline-native-target"
    onclick={onSelectAll}
  >
    {m.library_select_all()}
  </Button>
{/snippet}

{#snippet doneButton()}
  <Button
    type="button"
    look="bar-button"
    aria-keyshortcuts="Escape"
    class="bg-native-button-primary px-md whitespace-nowrap text-native-on-button-primary shadow-none inline-auto min-inline-native-target ios:backdrop-blur-none"
    onclick={onCancel}
  >
    {m.library_selection_done()}
  </Button>
{/snippet}

{#snippet androidBarButton({ look, label, icon, onclick, keys }: BarButton)}
  <Tooltip
    {label}
    type="button"
    aria-label={label}
    aria-keyshortcuts={keys}
    {onclick}
  >
    {#snippet child({ props })}
      <Button {...props} look="header-control" class={look}>
        <Icon name={icon} />
      </Button>
    {/snippet}
  </Tooltip>
{/snippet}

<h1 tabindex="-1" class="sr-only">{m.library_title()}</h1>
<div
  {...phoneForm}
  data-page-toolbar
  {@attach onIosPhone && marksPickingBar}
  {@attach onAndroidPhone ? fadesIn : reveal}
  {@attach onIosPhone && fitsSheetTitle}
  class={[
    SELECTION_REVEAL_LOOK,
    onAndroidPhone
      ? [ANDROID_BAR, androidPickingBar()]
      : [
          "sticky -inset-bs-page-top z-series-bar -ms-page-start -me-page-end -mbs-page-top flex ps-page-start pe-page-end pbs-page-top pbe-xs in-toolbar:-inset-bs-title-gap in-toolbar:-ms-gutter in-toolbar:-mbs-title-gap in-toolbar:border-be in-toolbar:border-border in-toolbar:px-lg in-toolbar:pbs-none in-toolbar:pbe-none in-toolbar:min-block-toolbar",
          onIosPhone ? [SHEET_HEAD, "items-start"] : "items-center",
          onIosTablet ? "flex-wrap justify-between" : "gap-sm",
          "bg-background",
        ],
  ]}
>
  {#if onAndroidPhone}
    {@render androidBarButton({
      look: ANDROID_NAVIGATION_ICON,
      label: m.library_cancel_selecting(),
      icon: "x",
      onclick: cancelFromTheBar,
      keys: "Escape",
    })}
    <p
      class={[
        "flex-1 truncate min-inline-none",
        ANDROID_BAR_TITLE_INSET,
        NATIVE_TOP_BAR.barTitle,
      ]}
      role="status"
    >
      {m.library_selected_series({ count })}
    </p>
    {@render androidBarButton({
      look: ANDROID_ACTION_ICON,
      label: m.library_select_all(),
      icon: "list-checks",
      onclick: onSelectAll,
      keys: selectAllKeys,
    })}
    {#if onInvert !== undefined}
      {@render androidBarButton({
        look: ANDROID_ACTION_ICON,
        label: m.library_invert_selection(),
        icon: "arrow-left-right",
        onclick: onInvert,
      })}
    {/if}
  {:else if onIosPhone}
    {@render selectAll()}
    <p
      class={[
        "flex-1 self-center wrap-break-word min-inline-min",
        foldingBarLook(platform).title,
        NATIVE_TOP_BAR.barTitle,
        CROWDED_TITLE,
      ]}
      aria-live="polite"
    >
      {m.library_selected_series({ count })}
    </p>
    {@render done()}
  {:else if onIosTablet}
    {@render selectAll()}
    <p
      class="order-last pbs-native-large-title-above pbe-native-large-title-below inline-full {NATIVE_TOP_BAR.largeTitle}"
      aria-live="polite"
    >
      <span class="truncate min-inline-none">
        {m.library_selected_series({ count })}
      </span>
    </p>
    {@render done()}
  {:else}
    <Tooltip
      label={m.library_cancel_selecting()}
      type="button"
      aria-label={m.library_cancel_selecting()}
      aria-keyshortcuts="Escape"
      onclick={onCancel}
    >
      {#snippet child({ props })}
        <Button
          {...props}
          look={onPhone ? "header-control" : "icon"}
          class={onPhone
            ? undefined
            : "block-touch-target inline-touch-target in-toolbar:block-pointer-button in-toolbar:inline-pointer-button"}
        >
          <X size={ICON_SIZE} aria-hidden="true" />
        </Button>
      {/snippet}
    </Tooltip>
    <p
      class={[
        "flex-1 truncate min-inline-none",
        bar?.title ?? "text-title font-semibold in-toolbar:text-body",
      ]}
      aria-live="polite"
    >
      {m.library_selected_series({ count })}
    </p>
    {#if bar === undefined}
      <Button
        type="button"
        {...onPhone ? { variant: "plain" } : { look: "text" }}
        aria-keyshortcuts={selectAllKeys}
        class={onPhone
          ? undefined
          : "flex items-center gap-sm px-xs text-body min-block-touch-target in-toolbar:text-small in-toolbar:min-block-pointer-button"}
        onclick={onSelectAll}
      >
        {m.library_select_all()}
        {#if isPointer(platform)}
          <Kbd>
            {usesCommandKey(platform)
              ? m.library_select_all_command()
              : m.library_select_all_control()}
          </Kbd>
        {/if}
      </Button>
    {:else}
      <div
        role="group"
        aria-label={m.library_selection_toolbar()}
        class="flex items-center"
      >
        <Tooltip
          label={m.library_select_all()}
          keys={[m.library_select_all_control()]}
          type="button"
          aria-keyshortcuts={selectAllKeys}
          onclick={onSelectAll}
        >
          {#snippet child({ props })}
            <Button {...props} look={bar.look}>
              <SquareCheck
                size={ICON_SIZE}
                aria-hidden="true"
                class={bar.icon}
              />
              <span class={bar.label}>{m.library_select_all()}</span>
            </Button>
          {/snippet}
        </Tooltip>
        {#each actions as { name, icon: Icon, label, act } (name)}
          <Button
            type="button"
            look={bar.look}
            disabled={count === 0}
            onclick={act}
          >
            <Icon size={ICON_SIZE} aria-hidden="true" class={bar.icon} />
            <span class={bar.label}>{label}</span>
          </Button>
        {/each}
      </div>
    {/if}
  {/if}
</div>
