<script lang="ts" module>
  export type ModalView = "phone" | "wide";
</script>

<script lang="ts">
  import {
    Dialog as DialogPrimitive,
    type WithoutChildrenOrChild,
  } from "bits-ui";
  import { type Snippet, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";

  import { DialogContent } from "#lib/components/ui/dialog/index.ts";
  import { DrawerContent } from "#lib/components/ui/drawer/index.ts";
  import type {
    SheetGround,
    SheetHeight,
  } from "#lib/components/ui/drawer/sheet.ts";
  import { SheetContent } from "#lib/components/ui/sheet/index.ts";
  import { MEDIUM_QUERY } from "#lib/page/breakpoints.ts";
  import { TYPED_FIELDS } from "#lib/page/typed-fields.ts";

  let {
    ref = $bindable(null),
    wideLook = "dialog",
    phoneLook = "drawer",
    wideClass,
    phoneClass,
    phoneHeight = "fit",
    phoneGround = "plain",
    phoneOverlayClass,
    wideOverlayClass,
    holdsBackHistory,
    onDismiss,
    onOpenAutoFocus,
    children,
    ...restProps
  }: Omit<WithoutChildrenOrChild<DialogPrimitive.ContentProps>, "class"> & {
    wideLook?: "dialog" | "sheet";
    phoneLook?: "drawer" | "dialog";
    wideClass?: string;
    phoneClass?: string;
    phoneHeight?: SheetHeight;
    phoneGround?: SheetGround;
    phoneOverlayClass?: string;
    wideOverlayClass?: string;
    holdsBackHistory?: boolean | undefined;
    onDismiss: () => void;
    children: Snippet<[ModalView]>;
  } = $props();

  const isWide = new MediaQuery(MEDIUM_QUERY);
  let isDrawnWide = untrack(() => isWide.current);
  let typedIn: string | undefined;

  function fieldTypedIn(): string | undefined {
    const field = document.activeElement;
    return field?.matches(TYPED_FIELDS) === true &&
      ref?.contains(field) === true
      ? field.id
      : undefined;
  }

  /** A window that crosses the width draws the content anew, so the field being typed in is noted to be found again. */
  $effect.pre(() => {
    if (isWide.current !== isDrawnWide) {
      isDrawnWide = isWide.current;
      typedIn = untrack(fieldTypedIn);
    }
  });

  function focusOnOpening(event: Event): void {
    const field =
      typedIn === undefined ? null : document.getElementById(typedIn);
    typedIn = undefined;
    if (field === null) {
      onOpenAutoFocus?.(event);
    } else {
      event.preventDefault();
      field.focus();
    }
  }
</script>

{#if !isWide.current && phoneLook === "dialog"}
  <DialogContent
    bind:ref
    class={phoneClass}
    overlayClass={phoneOverlayClass}
    {holdsBackHistory}
    onOpenAutoFocus={focusOnOpening}
    {...restProps}
  >
    {@render children("phone")}
  </DialogContent>
{:else if !isWide.current}
  <DrawerContent
    bind:ref
    class={phoneClass}
    height={phoneHeight}
    ground={phoneGround}
    {onDismiss}
    onOpenAutoFocus={focusOnOpening}
    {...restProps}
  >
    {@render children("phone")}
  </DrawerContent>
{:else if wideLook === "sheet"}
  <SheetContent
    bind:ref
    class={wideClass}
    onOpenAutoFocus={focusOnOpening}
    {...restProps}
  >
    {@render children("wide")}
  </SheetContent>
{:else}
  <DialogContent
    bind:ref
    class={wideClass}
    overlayClass={wideOverlayClass}
    {holdsBackHistory}
    onOpenAutoFocus={focusOnOpening}
    {...restProps}
  >
    {@render children("wide")}
  </DialogContent>
{/if}
