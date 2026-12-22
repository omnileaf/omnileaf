<script lang="ts">
  import { Plus } from "@lucide/svelte";
  import { tick } from "svelte";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Button, type ButtonLook } from "#lib/components/ui/button/index.ts";
  import { ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { type ActionLook, actionLookOn } from "#lib/page/action-group.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { EMPTY_MAIN_ACTION } from "#lib/page/empty-action.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import type { FolderAdding } from "./folder-adding.svelte";

  type Placement =
    | "page-heading"
    | "empty-state"
    | "card-foot"
    | "below-list"
    | "drop-area"
    | "list-row";

  const LOOKS = {
    "page-heading": "tinted",
    "empty-state": "primary",
    "card-foot": "outline",
    "below-list": "tinted",
    "drop-area": "outline",
    "list-row": "row",
  } satisfies Record<Placement, ButtonLook>;

  const PLACEMENTS = {
    "page-heading":
      "-my-sm gap-sm min-block-touch-target max-medium:rounded-full max-medium:text-accent max-medium:inline-touch-target medium:rounded-control medium:border medium:border-field medium:bg-card medium:ps-md medium:pe-lg medium:text-foreground desktop:text-label desktop:medium:-my-xs desktop:medium:min-block-pointer-button touch:max-medium:-me-sm",
    "empty-state": EMPTY_MAIN_ACTION,
    "card-foot":
      "gap-sm rounded-full border-foreground px-lg transition-control inline-full block-folders-button enabled:hover:tint-hover enabled:active:tint-pressed desktop:text-label",
    "below-list":
      "gap-sm rounded-full border border-accent px-lg text-accent inline-full min-block-touch-button touch:font-bold android:text-native-button-large android:touch:font-medium android:max-medium:tracking-native-button-large android:max-medium:border-native-button-outline-edge android:max-medium:text-muted android:max-medium:min-block-first-launch-button ios:rounded-ios-button desktop:rounded-control desktop:text-label desktop:min-block-pointer-button",
    "drop-area":
      "gap-sm rounded-control border-accent px-lg text-label transition-control min-block-pointer-target enabled:hover:tint-hover enabled:active:tint-pressed windows:rounded-shadcn-button windows:border-button-outline-edge windows:bg-button-outline windows:font-medium windows:border-be-windows-stroke-strong windows:min-block-shadcn-button",
    "list-row": `${ROW_FOCUS_RING} justify-start gap-native-row-gap ps-native-row-start pe-native-row-end text-accent text-native-row-title/native-row-title font-native-row-title tracking-native-row-title min-block-native-row inline-full`,
  } satisfies Record<Placement, string>;

  const ANDROID_LIST_ROW = "rounded-none font-regular text-foreground";

  const ICON_SIZE = 16;
  const LIST_ROW_ICON_SIZE = 22;
  const EMPTY_STATE_ICON_SIZE = 20;

  let {
    adding,
    placement,
    element = $bindable(null),
  }: {
    adding: FolderAdding;
    placement: Placement;
    element?: HTMLElement | null;
  } = $props();

  const android = androidListLook();
  const isInHeading = $derived(placement === "page-heading");
  const platform = currentPlatform();
  const width = new WindowWidth();
  const placedFit = $derived.by(() => {
    if (placement !== "list-row") {
      return `font-semibold ${PLACEMENTS[placement]}`;
    }
    return android.isOn
      ? `${PLACEMENTS[placement]} ${ANDROID_LIST_ROW}`
      : PLACEMENTS[placement];
  });
  const placed = $derived<ActionLook>({
    button: { look: LOOKS[placement] },
    fit: placedFit,
  });
  const shown = $derived(
    placement === "empty-state"
      ? actionLookOn(platform, width.current, "main", placed)
      : placed,
  );
  const isKitButton = $derived(
    platform === "android" && "variant" in shown.button,
  );

  async function pick(): Promise<void> {
    const trigger = element;
    if (
      placement !== "drop-area" ||
      trigger === null ||
      trigger !== document.activeElement
    ) {
      await adding.add();
      return;
    }

    const focusMoved = new AbortController();
    document.addEventListener(
      "focusin",
      (event) => {
        if (event.target !== trigger && event.target !== document.body) {
          focusMoved.abort();
        }
      },
      { capture: true, signal: focusMoved.signal },
    );
    try {
      await adding.add(async () => {
        await tick();
        if (
          !focusMoved.signal.aborted &&
          trigger.isConnected &&
          document.activeElement === document.body
        ) {
          trigger.focus({ preventScroll: true });
        }
      });
    } finally {
      focusMoved.abort();
    }
  }
</script>

<Tooltip
  bind:ref={element}
  label={isInHeading ? m.library_add_folder() : undefined}
  type="button"
  disabled={adding.isPickDisabled}
  onclick={() => {
    void pick();
  }}
>
  {#snippet child({ props })}
    <Button
      {...props}
      {...shown.button}
      class={[
        "inline-flex shrink-0 items-center justify-center",
        !isKitButton && "disabled:opacity-60",
        shown.fit,
      ]}
    >
      {#if (placement === "list-row" || placement === "below-list") && android.isOn}
        <Icon name="plus" class={{ "text-muted": placement === "list-row" }} />
      {:else if placement === "empty-state" && android.isOn}
        <Icon name="folder-plus" size={EMPTY_STATE_ICON_SIZE} />
      {:else}
        <Plus
          size={placement === "list-row" ? LIST_ROW_ICON_SIZE : ICON_SIZE}
        />
      {/if}
      <span class={{ "max-medium:sr-only": isInHeading }}>
        {m.library_add_folder()}
      </span>
    </Button>
  {/snippet}
</Tooltip>
