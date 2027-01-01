<script lang="ts">
  import { FolderSearch, Info } from "@lucide/svelte";

  import {
    Alert,
    AlertDescription,
    AlertTitle,
  } from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { Platform } from "#lib/ipc/bindings.ts";
  import { keepOwnForm, WindowWidth } from "#lib/page/breakpoints.ts";
  import { phoneOf } from "#lib/page/platform.ts";
  import { openedFromLabel } from "#lib/page/show-file.ts";
  import { m } from "#lib/paraglide/messages.js";

  const TODAYS_LOOK = {
    icon: FolderSearch,
    iconName: "folder-search",
    banner: "",
    title: "text-small font-semibold",
    body: "text-small text-muted",
  } as const;
  const ANDROID_LOOK = {
    icon: Info,
    iconName: "info",
    banner: "rounded-android-md shadow-android-level-2",
    title: "text-body font-medium touch:android:max-medium:text-body",
    body: "text-label text-muted",
  } as const;

  const IPHONE_LOOK = {
    icon: FolderSearch,
    iconName: "folder-search",
    banner:
      "rounded-native-notice-tall border-0 bg-native-notice text-native-on-notice shadow-native-notice-lift backdrop-blur-glass backdrop-saturate-180",
    title:
      "text-native-notice-title leading-native-notice-title font-native-notice-title tracking-native-notice-title",
    body: "text-native-notice-body leading-native-notice-body font-native-notice-body tracking-native-notice-body text-native-on-notice",
  } as const;

  let {
    platform,
    isAnnounced,
    onAddFolder,
  }: {
    platform: Platform;
    isAnnounced: boolean;
    onAddFolder?: (() => void) | undefined;
  } = $props();

  const ownForm = keepOwnForm();
  const width = new WindowWidth();
  const look = $derived(
    platform === "android"
      ? ANDROID_LOOK
      : phoneOf(platform, width.current) === "ios"
        ? IPHONE_LOOK
        : TODAYS_LOOK,
  );
</script>

<Alert
  tone="plain"
  icon={look.icon}
  iconName={look.iconName}
  role={isAnnounced ? undefined : "status"}
  data-opened-outside
  {...ownForm}
  class={[
    "reader-between-bars",
    onAddFolder !== undefined && "medium:grid-cols-alert-action",
    look.banner,
  ]}
>
  <AlertTitle class={look.title}>
    {openedFromLabel(platform)}
  </AlertTitle>
  <AlertDescription class={look.body}>
    {m.reader_opened_outside_library_body()}
  </AlertDescription>
  {#if onAddFolder !== undefined}
    <div
      class="col-span-full -mx-lg mbs-sm -mbe-lg flex justify-end border-bs border-border px-sm medium:col-span-1 medium:col-start-3 medium:row-span-2 medium:row-start-1 medium:-my-lg medium:me-none medium:items-center medium:border-0 medium:px-none"
    >
      <Button
        variant="plain"
        class="medium:sticky medium:inset-be-none"
        onclick={onAddFolder}
      >
        {m.reader_opened_outside_library_add_folder()}
      </Button>
    </div>
  {/if}
</Alert>
