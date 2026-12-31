<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import {
    Empty,
    EmptyDescription,
    EmptyMedia,
    EmptyTitle,
  } from "#lib/components/ui/empty/index.ts";
  import { emptyLook } from "#lib/components/ui/empty/looks.ts";
  import { Icon as NamedIcon } from "#lib/components/ui/icon/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";

  import { WindowWidth } from "./breakpoints";
  import type { Glyph } from "./glyph";
  import { currentPlatform, phoneOf } from "./platform";

  let {
    icon: Icon,
    iconName,
    title,
    body,
    role,
    isBareOnIphone = false,
    class: className,
    children,
  }: {
    icon: Glyph;
    iconName?: IconName | undefined;
    title: string;
    body: string;
    role?: "alert";
    /** Draws an iPhone's bare accent glyph over larger words, from the icon's name. */
    isBareOnIphone?: boolean;
    class?: ClassValue | undefined;
    children?: Snippet;
  } = $props();

  const ICON_SIZE = 24;
  const ANDROID_ICON_SIZE = 48;
  const ANDROID_TITLE =
    "text-native-empty/native-empty tracking-native-empty font-normal";

  const titleId = $props.id();
  const look = emptyLook(currentPlatform());
  const width = new WindowWidth();
  const isBare = $derived(
    isBareOnIphone && phoneOf(currentPlatform(), width.current) === "ios",
  );
  const IOS_TITLE =
    "mbs-xs text-native-empty/native-empty font-native-empty-title tracking-native-empty";
  const IOS_BODY =
    "text-native-empty/native-empty font-native-empty-body tracking-native-empty text-muted";
  const android = {
    get isOn(): boolean {
      return phoneOf(currentPlatform(), width.current) === "android";
    },
  };
</script>

<Empty
  aria-labelledby={titleId}
  {role}
  class={[
    "flex-1 justify-center px-xl pbe-empty-lift",
    android.isOn && "text-wrap",
    className,
  ]}
>
  <EmptyMedia
    class={[
      android.isOn && "bg-transparent text-muted block-auto inline-auto",
      isBare && "bg-transparent text-accent block-auto inline-auto",
    ]}
  >
    {#if android.isOn && iconName !== undefined}
      <NamedIcon name={iconName} size={ANDROID_ICON_SIZE} />
    {:else if isBare && iconName !== undefined}
      <NamedIcon
        name={iconName}
        class="block-empty-icon-phone inline-empty-icon-phone"
      />
    {:else if android.isOn}
      <Icon size={ANDROID_ICON_SIZE} />
    {:else}
      <Icon size={ICON_SIZE} class="block-empty-icon inline-empty-icon" />
    {/if}
  </EmptyMedia>
  <EmptyTitle
    id={titleId}
    class={[android.isOn && ANDROID_TITLE, isBare && IOS_TITLE]}
  >
    {title}
  </EmptyTitle>
  <EmptyDescription
    class={android.isOn
      ? [ROW_SUBTITLE_TYPE, "mbs-sm text-muted", look.prose]
      : [isBare ? IOS_BODY : "text-small", look.prose]}
  >
    {body}
  </EmptyDescription>
  {@render children?.()}
</Empty>
