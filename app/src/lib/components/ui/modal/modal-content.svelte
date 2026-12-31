<script lang="ts" module>
  export type ModalView = "phone" | "wide";
</script>

<script lang="ts">
  import {
    Dialog as DialogPrimitive,
    type WithoutChildrenOrChild,
  } from "bits-ui";
  import { type Snippet, untrack } from "svelte";

  import { DialogContent } from "#lib/components/ui/dialog/index.ts";
  import { DrawerContent } from "#lib/components/ui/drawer/index.ts";
  import type {
    SheetGround,
    SheetHeight,
  } from "#lib/components/ui/drawer/sheet.ts";
  import { SheetContent } from "#lib/components/ui/sheet/index.ts";
  import { AndroidPhoneEitherWay } from "#lib/page/android-phone-either-way.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { TYPED_FIELDS } from "#lib/page/typed-fields.ts";

  import { ModalOpener } from "./modal-opener";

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
    keepsPhoneForm = false,
    onDismiss,
    onOpenAutoFocus,
    onCloseAutoFocus,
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
    wideOverlayClass?: string | undefined;
    holdsBackHistory?: boolean | undefined;
    /** Gives an Android phone held on its side the form it has upright. */
    keepsPhoneForm?: boolean;
    onDismiss: () => void;
    children: Snippet<[ModalView]>;
  } = $props();

  const width = new WindowWidth();
  const eitherWay = new AndroidPhoneEitherWay();
  const isNarrow = $derived(
    width.current === "compact" || (keepsPhoneForm && eitherWay.isOn),
  );
  let isDrawnNarrow = untrack(() => isNarrow);
  let typedIn: string | undefined;
  let isDrawnAnew = false;
  const opener = new ModalOpener();

  function fieldTypedIn(): string | undefined {
    const field = document.activeElement;
    return field?.matches(TYPED_FIELDS) === true &&
      ref?.contains(field) === true
      ? field.id
      : undefined;
  }

  /** A window that crosses the width draws the content anew, so the field being typed in is noted to be found again. */
  $effect.pre(() => {
    if (isNarrow !== isDrawnNarrow) {
      isDrawnNarrow = isNarrow;
      typedIn = untrack(fieldTypedIn);
      isDrawnAnew = untrack(() => ref?.dataset.state === "open");
    }
  });

  function focusOnOpening(event: Event): void {
    if (!isDrawnAnew) {
      opener.note(document.activeElement);
    }
    isDrawnAnew = false;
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

  function focusOnClosing(event: Event): void {
    onCloseAutoFocus?.(event);
    if (event.defaultPrevented) {
      return;
    }
    const { standIn } = opener;
    if (standIn !== undefined) {
      event.preventDefault();
      standIn.focus({ preventScroll: true });
    }
  }
</script>

{#if isNarrow && phoneLook === "dialog"}
  <DialogContent
    bind:ref
    class={phoneClass}
    overlayClass={phoneOverlayClass}
    {holdsBackHistory}
    onOpenAutoFocus={focusOnOpening}
    onCloseAutoFocus={focusOnClosing}
    {...restProps}
  >
    {@render children("phone")}
  </DialogContent>
{:else if isNarrow}
  <DrawerContent
    bind:ref
    class={phoneClass}
    height={phoneHeight}
    ground={phoneGround}
    {keepsPhoneForm}
    {onDismiss}
    onOpenAutoFocus={focusOnOpening}
    onCloseAutoFocus={focusOnClosing}
    {...restProps}
  >
    {@render children("phone")}
  </DrawerContent>
{:else if wideLook === "sheet"}
  <SheetContent
    bind:ref
    class={wideClass}
    dimsBehind={wideOverlayClass !== undefined}
    overlayClass={wideOverlayClass}
    onOpenAutoFocus={focusOnOpening}
    onCloseAutoFocus={focusOnClosing}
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
    onCloseAutoFocus={focusOnClosing}
    {...restProps}
  >
    {@render children("wide")}
  </DialogContent>
{/if}
