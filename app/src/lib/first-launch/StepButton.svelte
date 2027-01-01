<script lang="ts">
  import type { Snippet } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { usesSetupPages } from "./setup-pages.ts";
  import {
    iosVariantOf,
    setupVariantOf,
    stepButtonClass,
    type StepButtonKind,
  } from "./step-button.ts";

  let {
    ref = $bindable(null),
    kind,
    disabled = false,
    isBusy = false,
    isWorking = false,
    onclick,
    children,
  }: {
    ref?: HTMLElement | null;
    kind: StepButtonKind;
    disabled?: boolean;
    isBusy?: boolean;
    /** Shows the spinner beside the words while the button does what it was asked. */
    isWorking?: boolean;
    onclick: () => void;
    children: Snippet;
  } = $props();

  const platform = currentPlatform();
  const isSetupPage = usesSetupPages(platform);
  const iosPhone = new IosPhone();
  const classes = $derived(stepButtonClass(kind, platform));

  function click(): void {
    if (!isBusy && !isWorking) {
      onclick();
    }
  }
</script>

{#if isSetupPage}
  <Button
    bind:ref
    type="button"
    variant={setupVariantOf(kind)}
    {disabled}
    aria-disabled={isBusy || undefined}
    class={classes}
    onclick={click}
  >
    {@render children()}
  </Button>
{:else if platform === "ios"}
  <Button
    bind:ref
    type="button"
    variant={iosVariantOf(kind)}
    size="large"
    {disabled}
    isBusy={isWorking}
    aria-disabled={isBusy || isWorking || undefined}
    class={iosPhone.isOn ? "inline-full" : ""}
    onclick={click}
  >
    {@render children()}
  </Button>
{:else}
  <Button
    bind:ref
    type="button"
    look={kind}
    size="large"
    {disabled}
    isBusy={isWorking}
    aria-disabled={isBusy || isWorking || undefined}
    class={classes}
    onclick={click}
  >
    {@render children()}
  </Button>
{/if}
