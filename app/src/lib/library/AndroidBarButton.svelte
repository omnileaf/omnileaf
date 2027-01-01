<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";

  import { IconCount } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import { LARGE_QUERY, takePhoneForm } from "#lib/page/breakpoints.ts";

  const LABEL_ICON_SIZE = 20;

  let {
    icon,
    words,
    count,
    isOpen,
    buttonProps,
  }: {
    icon: IconName;
    words: string;
    count?: string | undefined;
    isOpen: boolean;
    buttonProps: Record<string, unknown>;
  } = $props();

  const phoneForm = takePhoneForm();
  const isLarge = new MediaQuery(LARGE_QUERY);
</script>

{#if isLarge.current}
  <Button
    {...buttonProps}
    variant={count === undefined ? "outline" : "secondary"}
  >
    <IconCount {count}>
      <Icon name={icon} size={LABEL_ICON_SIZE} />
    </IconCount>
    {words}
  </Button>
{:else}
  <Button
    {...buttonProps}
    {...phoneForm}
    look="header-control"
    class={[
      "relative block-native-target inline-native-target",
      !isOpen && "hover:tint-hover active:tint-pressed",
    ]}
  >
    <IconCount {count}>
      <Icon name={icon} />
    </IconCount>
  </Button>
{/if}
