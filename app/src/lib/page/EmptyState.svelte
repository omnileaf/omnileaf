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

  import type { Glyph } from "./glyph";
  import { currentPlatform } from "./platform";

  let {
    icon: Icon,
    iconName,
    title,
    body,
    role,
    iosIcon,
    headingLevel = 2,
    class: className,
    children,
  }: {
    icon: Glyph;
    iconName?: IconName | undefined;
    title: string;
    body: string;
    role?: "alert";
    /** The glyph iPhone and iPad draw bare, in the accent, over larger words. */
    iosIcon?: IconName | undefined;
    headingLevel?: 1 | 2;
    class?: ClassValue | undefined;
    children?: Snippet;
  } = $props();

  const ICON_SIZE = 24;
  const ANDROID_ICON_SIZE = 48;
  const ANDROID_TITLE =
    "text-native-empty/native-empty tracking-native-empty font-normal";
  const IOS = {
    media: "bg-transparent text-accent block-auto inline-auto",
    icon: "block-empty-icon-phone inline-empty-icon-phone",
    title:
      "mbs-xs text-native-empty/native-empty font-native-empty-title tracking-native-empty iphone-side:mbs-none",
    body: "text-native-empty/native-empty font-native-empty-body tracking-native-empty text-muted",
  };

  const titleId = $props.id();
  const platform = currentPlatform();
  const look = emptyLook(platform);
  const isAndroid = platform === "android";
  const ios = platform === "ios" ? IOS : undefined;
</script>

<Empty
  aria-labelledby={titleId}
  {role}
  class={[
    "flex-1 justify-center px-xl pbe-empty-lift iphone-side:gap-xs",
    isAndroid && "text-wrap",
    className,
  ]}
>
  <EmptyMedia
    class={isAndroid
      ? "bg-transparent text-muted block-auto inline-auto"
      : (ios?.media ?? "")}
  >
    {#if isAndroid && iconName !== undefined}
      <NamedIcon name={iconName} size={ANDROID_ICON_SIZE} />
    {:else if ios !== undefined && iosIcon !== undefined}
      <NamedIcon name={iosIcon} class={ios.icon} />
    {:else if isAndroid}
      <Icon size={ANDROID_ICON_SIZE} />
    {:else}
      <Icon
        size={ICON_SIZE}
        class={ios?.icon ?? "block-empty-icon inline-empty-icon"}
      />
    {/if}
  </EmptyMedia>
  <EmptyTitle
    id={titleId}
    level={headingLevel}
    class={isAndroid ? ANDROID_TITLE : (ios?.title ?? "")}
  >
    {title}
  </EmptyTitle>
  <EmptyDescription
    class={isAndroid
      ? [ROW_SUBTITLE_TYPE, "mbs-sm text-muted", look.prose]
      : [ios?.body ?? "text-small", look.prose]}
  >
    {body}
  </EmptyDescription>
  {@render children?.()}
</Empty>
