<script lang="ts">
  import { cn } from "#lib/components/cn.ts";
  import {
    BUTTON_LOOKS,
    variantClasses,
  } from "#lib/components/ui/button/looks.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    iosVariantOf,
    stepButtonClass,
    type StepButtonKind,
  } from "./step-button.ts";

  let { kind, label }: { kind: StepButtonKind; label: string } = $props();

  const platform = currentPlatform();
  const iosPhone = new IosPhone();
  const look = $derived(
    platform === "ios"
      ? [
          variantClasses(iosVariantOf(kind), "large", false, platform),
          iosPhone.isOn && "inline-full",
        ]
      : [BUTTON_LOOKS[kind], stepButtonClass(kind, platform)],
  );
</script>

<Tooltip
  label={m.reader_coming_soon({ feature: label })}
  type="button"
  aria-disabled="true"
  class={cn(look)}
>
  {label}
</Tooltip>
