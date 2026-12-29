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
    iphoneIcon,
    class: className,
    children,
  }: {
    icon: Glyph;
    iconName?: IconName | undefined;
    title: string;
    body: string;
    role?: "alert";
    /** The glyph an iPhone draws bare, in the accent, over larger words. */
    iphoneIcon?: IconName | undefined;
    class?: ClassValue | undefined;
    children?: Snippet;
  } = $props();

  const ICON_SIZE = 24;
  const ANDROID_ICON_SIZE = 48;
  const ANDROID_TITLE =
    "text-native-empty/native-empty tracking-native-empty font-normal";

  const titleId = $props.id();
  const platform = currentPlatform();
  const look = emptyLook(platform);
  const isAndroid = platform === "android";
  const width = new WindowWidth();
  const bareIcon = $derived(
    phoneOf(platform, width.current) === "ios" ? iphoneIcon : undefined,
  );
  const isBare = $derived(bareIcon !== undefined);
  const IOS_TITLE =
    "mbs-xs text-native-empty/native-empty font-native-empty-title tracking-native-empty";
  const IOS_BODY =
    "text-native-empty/native-empty font-native-empty-body tracking-native-empty text-muted";
</script>

<Empty
  aria-labelledby={titleId}
  {role}
  class={[
    "flex-1 justify-center px-xl pbe-empty-lift",
    isAndroid && "text-wrap",
    className,
  ]}
>
  <EmptyMedia
    class={[
      isAndroid && "bg-transparent text-muted block-auto inline-auto",
      isBare && "bg-transparent text-accent block-auto inline-auto",
    ]}
  >
    {#if isAndroid && iconName !== undefined}
      <NamedIcon name={iconName} size={ANDROID_ICON_SIZE} />
    {:else if bareIcon !== undefined}
      <NamedIcon
        name={bareIcon}
        class="block-empty-icon-phone inline-empty-icon-phone"
      />
    {:else if isAndroid}
      <Icon size={ANDROID_ICON_SIZE} />
    {:else}
      <Icon size={ICON_SIZE} class="block-empty-icon inline-empty-icon" />
    {/if}
  </EmptyMedia>
  <EmptyTitle
    id={titleId}
    class={[isAndroid && ANDROID_TITLE, isBare && IOS_TITLE]}
  >
    {title}
  </EmptyTitle>
  <EmptyDescription
    class={isAndroid
      ? [ROW_SUBTITLE_TYPE, "mbs-sm text-muted", look.prose]
      : [isBare ? IOS_BODY : "text-small", look.prose]}
  >
    {body}
  </EmptyDescription>
  {@render children?.()}
</Empty>
