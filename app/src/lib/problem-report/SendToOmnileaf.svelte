<script lang="ts">
  import { CircleAlert, Send } from "@lucide/svelte";

  import { Alert, AlertTitle } from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import {
    OUTLINED_FIELD_CONTROL,
    OutlinedField,
  } from "#lib/components/ui/outlined-field/index.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    IOS_GROUP,
    IOS_GROUP_HEADING,
    IOS_NOTE,
    IOS_PLATE,
  } from "#lib/settings/ios-group-look.ts";

  import { reportLook } from "./report-look.ts";
  import { CurrentReportRowsLook } from "./report-rows-look.ts";
  import type { ReportSharing } from "./report-sharing.svelte";
  import { failureMessage } from "./share-failure";

  const ICON_SIZE = 16;
  const PHONE_ICON_SIZE = 24;

  let { sharing }: { sharing: ReportSharing } = $props();

  const platform = currentPlatform();
  const isIos = platform === "ios";
  const rowsLook = new CurrentReportRowsLook();
  const android = androidListLook();
  const look = $derived(reportLook(platform, rowsLook.current));
  const fieldId = $props.id();
  const hintId = `${fieldId}-hint`;
  const refusalId = `${fieldId}-refusal`;
  const noteId = `${fieldId}-note`;

  const failure = $derived(
    sharing.failure?.way === "send" ? sharing.failure : undefined,
  );
  const isAddressRefused = $derived(failure?.code === "replyAddressInvalid");
</script>

{#snippet replyField(fieldClass: string, placeholder?: string)}
  <Input
    id={fieldId}
    type="email"
    autocomplete="email"
    {placeholder}
    aria-describedby={isAddressRefused ? `${hintId} ${refusalId}` : hintId}
    aria-invalid={isAddressRefused}
    value={sharing.replyTo}
    oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
      sharing.replyTo = event.currentTarget.value;
    }}
    class={fieldClass}
  />
{/snippet}

{#snippet refusal()}
  {#if failure !== undefined && isAddressRefused}
    <p
      id={refusalId}
      role="alert"
      class="flex items-start gap-xs text-small text-danger"
    >
      <CircleAlert size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
      {failureMessage(failure)}
    </p>
  {/if}
{/snippet}

{#snippet sendFailure()}
  <div role="alert">
    {#if failure !== undefined && !isAddressRefused}
      <Alert
        tone="warning"
        icon={CircleAlert}
        iconName="circle-alert"
        class="mbs-md"
      >
        <AlertTitle>{failureMessage(failure)}</AlertTitle>
      </Alert>
    {/if}
  </div>
{/snippet}

{#if isIos}
  <div class={IOS_GROUP}>
    <label for={fieldId} class={IOS_GROUP_HEADING}>
      {m.report_reply_email()}
    </label>
    <div class={IOS_PLATE}>
      {@render replyField(look.field, m.report_reply_email_placeholder())}
    </div>
    <p id={hintId} class={IOS_NOTE}>{m.report_reply_email_hint()}</p>
    {@render refusal()}
  </div>
  <div class={IOS_GROUP}>
    <Button
      type="button"
      {...look.send}
      size="large"
      aria-describedby={noteId}
      onClickPromise={() => sharing.share("send")}
    >
      <Icon name="send" />
      {m.report_send()}
    </Button>
    <p id={noteId} class={["text-center", IOS_NOTE]}>{m.report_send_note()}</p>
    {@render sendFailure()}
  </div>
{:else}
  <div
    class={[
      "mbe-xs flex flex-col android:mbe-none",
      android.isOn ? "mbs-sm" : "mbs-lg",
    ]}
  >
    <div
      class={["flex flex-col", android.isOn ? "gap-xs" : "gap-sm", look.card]}
    >
      {#if android.isOn}
        <OutlinedField
          label={m.report_reply_email()}
          labelFor={fieldId}
          isInvalid={isAddressRefused}
          isEmpty={sharing.replyTo === ""}
        >
          {@render replyField(OUTLINED_FIELD_CONTROL)}
        </OutlinedField>
      {:else}
        <label for={fieldId} class="text-label font-medium">
          {m.report_reply_email()}
        </label>
        {@render replyField(look.field, m.report_reply_email_placeholder())}
      {/if}
      <p
        id={hintId}
        class={[
          "text-muted",
          android.isOn ? "px-lg text-caption" : "text-small",
        ]}
      >
        {m.report_reply_email_hint()}
      </p>
      {@render refusal()}
    </div>
    <div class={["flex flex-col", android.isOn ? "mbs-lg" : "mbs-xl gap-sm"]}>
      <Button
        type="button"
        {...look.send}
        size={android.isOn ? "large" : "regular"}
        aria-describedby={noteId}
        onClickPromise={() => sharing.share("send")}
      >
        {#if android.isOn}
          <Icon name="send" size={PHONE_ICON_SIZE} />
        {:else}
          <Send size={ICON_SIZE} aria-hidden="true" />
        {/if}
        {m.report_send()}
      </Button>
      <p
        id={noteId}
        class={[
          "text-small text-muted",
          android.isOn ? "mbs-sm pbe-sm" : "mbs-md",
        ]}
      >
        {m.report_send_note()}
      </p>
    </div>
    {@render sendFailure()}
  </div>
{/if}
