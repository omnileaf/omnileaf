<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";

  import {
    Alert,
    AlertActions,
    AlertButton,
    AlertDescription,
    AlertDismiss,
    AlertTitle,
  } from "#lib/components/ui/alert/index.ts";
  import type { MissingFolder } from "#lib/ipc/bindings.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { standInMissingFolder } from "#lib/screenshot-mode/stand-ins.ts";

  import {
    ALERT_TEXT_BUTTON,
    missingFolderCardOf,
  } from "./missing-folder-card.ts";
  import type { MissingFolderActions } from "./missing-folder-notices.ts";
  import { AndroidPhone } from "./android-phone.svelte.ts";
  import NativeMissingFolderCard from "./NativeMissingFolderCard.svelte";

  let {
    missing,
    isStillFailing,
    handlers,
    onHide,
    onDismiss,
  }: {
    missing: MissingFolder;
    isStillFailing: boolean;
    handlers: MissingFolderActions;
    onHide: (missing: MissingFolder) => void;
    onDismiss: (missing: MissingFolder) => void;
  } = $props();

  const android = new AndroidPhone();
  const screenshotMode = getScreenshotMode();
  const shown = $derived(
    screenshotMode.isOn ? standInMissingFolder(missing) : missing,
  );
</script>

{#if currentPlatform() === "ios"}
  <NativeMissingFolderCard
    {missing}
    {isStillFailing}
    {handlers}
    {onHide}
    {onDismiss}
  />
{:else}
  {@const content = missingFolderCardOf({
    missing,
    shown,
    isStillFailing,
    handlers,
    onHide,
    platform: currentPlatform(),
    isAndroidPhone: android.isOn,
  })}
  <div role="status">
    <Alert
      tone="warning"
      icon={TriangleAlert}
      iconName="triangle-alert"
      class={[
        "rounded-card",
        android.isOn && "items-start gap-y-xs *:data-icon:row-span-3",
      ]}
    >
      <AlertTitle
        class={android.isOn
          ? "text-native-notice-label/native-notice-label tracking-native-notice-label"
          : undefined}
      >
        {content.title}
      </AlertTitle>
      <AlertDismiss
        label={m.notice_dismiss()}
        class={android.isOn
          ? "native-target col-start-auto row-start-auto text-muted opacity-100 before:block-auto before:inline-auto"
          : undefined}
        onDismiss={() => {
          onDismiss(missing);
        }}
      />
      <AlertDescription
        class={android.isOn
          ? "text-native-notice-body/native-notice-body tracking-native-notice-body"
          : undefined}
      >
        {content.body}
      </AlertDescription>
      <AlertActions
        class={android.isOn ? "-ms-md mbs-xs" : "col-span-2 -ms-md"}
      >
        {#each content.actions as action, index (index)}
          <AlertButton
            emphasis="quiet"
            class={ALERT_TEXT_BUTTON}
            aria-label={action.name}
            onclick={action.run}
          >
            {action.label}
          </AlertButton>
        {/each}
      </AlertActions>
    </Alert>
  </div>
{/if}
