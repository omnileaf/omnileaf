<script lang="ts">
  import { CircleAlert, Eye, FileX } from "@lucide/svelte";
  import { onMount, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import {
    Alert,
    AlertActions,
    AlertButton,
    AlertTitle,
  } from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    IOS_ROW_SUBTITLE_TYPE,
    IOS_ROW_TITLE_TYPE,
    ROW_SUBTITLE_TYPE,
    ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type { FileType } from "#lib/ipc/bindings.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { getHiddenFileTypes } from "#lib/library/hidden-file-types.svelte.ts";
  import { MAY_LAPSE, noticeFailureOf } from "#lib/notices/notice-failure.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { retryableUndo } from "#lib/notices/retryable-undo.ts";
  import { PLATED_LIST } from "#lib/page/plates.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { fileTypeLabel } from "#lib/reader/file-types.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { FLUSH_LIST, FLUSH_NOTE } from "#lib/settings/android-flush-look.ts";
  import GroupedGround from "#lib/settings/GroupedGround.svelte";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";

  const ICON_SIZE = 18;
  const BUTTON_ICON_SIZE = 16;
  const PHONE_ICON_SIZE = 24;
  const ROW =
    "flex items-center gap-md py-sm ps-lg pe-sm min-block-phone-row touch:medium:ps-list-row desktop:ps-list-row desktop:min-block-settings-row";
  const ANDROID_ROW =
    "flex items-center gap-native-row-gap py-native-row-block ps-native-row-start min-block-native-row-two";
  const TILE =
    "flex shrink-0 items-center justify-center rounded-tile border border-border bg-card block-entry-tile inline-entry-tile";
  const PHONE_ROW_BUTTON =
    "native-target rounded-full text-muted block-native-button inline-native-button hover:bg-hover active:bg-pressed";
  const ROW_BUTTON =
    "transition-control block-touch-target inline-touch-target hover:bg-hover active:bg-pressed ios:rounded-ios-button desktop:rounded-shadcn-control desktop:block-compact-button desktop:inline-compact-button";

  const android = androidListLook();
  const phone = new AndroidPhone();
  const notices = getNotices();
  const hiddenFileTypes = getHiddenFileTypes();

  let list = $state<HTMLUListElement | null>(null);
  let none = $state<HTMLParagraphElement | null>(null);
  const showing = new SvelteSet<FileType>();

  async function focusAfterRemoving(index: number): Promise<void> {
    await tick();
    const buttons =
      list?.querySelectorAll<HTMLButtonElement>("[data-shows-type]");
    const next = buttons?.[Math.min(index, buttons.length - 1)];
    (next ?? none)?.focus();
  }

  async function focusRestored(fileType: FileType): Promise<void> {
    await tick();
    list
      ?.querySelector<HTMLButtonElement>(`[data-shows-type="${fileType}"]`)
      ?.focus();
  }

  async function show(
    fileType: FileType,
    types: readonly FileType[],
  ): Promise<void> {
    if (showing.has(fileType)) {
      return;
    }
    showing.add(fileType);
    const type = fileTypeLabel(fileType);
    const index = types.indexOf(fileType);
    try {
      const shown = await hiddenFileTypes.showAgain(fileType);
      if (shown.status === "error") {
        noticeFailureOf(
          notices,
          shown.error,
          m.hidden_file_type_show_failed({ type }),
          MAY_LAPSE,
        );
        return;
      }
      notices.offerUndo({
        title: m.file_type_shown({ type }),
        undo: retryableUndo(
          notices,
          () => hiddenFileTypes.hideAgain(fileType),
          () => focusRestored(fileType),
        ),
      });
      await focusAfterRemoving(index);
    } finally {
      showing.delete(fileType);
    }
  }

  onMount(() => {
    void hiddenFileTypes.load();
  });
</script>

<GroupedGround>
  <SectionHeading
    title={m.hidden_file_types_title()}
    parent={{ route: "/(app)/settings/library", title: m.library_title() }}
  />
  {#if hiddenFileTypes.reading.kind === "failed"}
    <div class="mbs-pane-gap ios:max-medium:mbs-sm android:mbs-none">
      <Alert
        tone="warning"
        icon={CircleAlert}
        iconName="circle-alert"
        role="alert"
      >
        <AlertTitle>{m.hidden_file_types_failed()}</AlertTitle>
        <AlertActions>
          <AlertButton
            emphasis="quiet"
            onclick={() => {
              void hiddenFileTypes.load();
            }}
          >
            {m.hidden_file_types_try_again()}
          </AlertButton>
        </AlertActions>
      </Alert>
    </div>
  {:else if hiddenFileTypes.reading.kind === "read"}
    {const types = $derived(hiddenFileTypes.reading.types)}
    <div
      class="mbs-pane-gap flex flex-col gap-sm ios:max-medium:mbs-sm android:mbs-none android:gap-none"
    >
      {#if types.length === 0}
        <p
          bind:this={none}
          tabindex="-1"
          class={[
            "outline-none",
            android.isOn
              ? FLUSH_NOTE
              : "text-detail text-muted ios:px-lg ios:text-footnote",
          ]}
        >
          {m.hidden_file_types_none()}
        </p>
      {:else}
        <p
          class={android.isOn
            ? FLUSH_NOTE
            : "text-detail text-muted ios:px-lg ios:text-footnote"}
        >
          {m.hidden_file_types_intro()}
        </p>
        <ul
          bind:this={list}
          data-settings-group
          aria-label={m.hidden_file_types_title()}
          class={android.isOn ? FLUSH_LIST : ["rounded-list", PLATED_LIST]}
        >
          {#each types as fileType (fileType)}
            {const type = $derived(fileTypeLabel(fileType))}
            {const label = $derived(m.hidden_file_type_show({ type }))}
            <li
              class={android.isOn
                ? [ANDROID_ROW, phone.isOn ? "pe-xl" : "pe-sm"]
                : ROW}
            >
              {#if android.isOn}
                <Icon
                  name="file-x"
                  class={["shrink-0", phone.isOn && "text-muted"]}
                />
              {:else}
                <span aria-hidden="true" class={TILE}>
                  <FileX size={ICON_SIZE} />
                </span>
              {/if}
              <span
                class={[
                  "flex flex-1 flex-col min-inline-none",
                  !android.isOn && "gap-2xs",
                ]}
              >
                <span
                  class={[
                    "wrap-anywhere",
                    android.isOn
                      ? ROW_TITLE_TYPE
                      : ["font-semibold", IOS_ROW_TITLE_TYPE],
                  ]}
                >
                  {type}
                </span>
                <span
                  class={[
                    "text-muted",
                    android.isOn
                      ? ROW_SUBTITLE_TYPE
                      : ["text-detail", IOS_ROW_SUBTITLE_TYPE],
                  ]}
                >
                  {m.hidden_file_type_ending({ extension: fileType })}
                </span>
              </span>
              <Tooltip {label}>
                {#snippet child({ props })}
                  <Button
                    {...props}
                    look="icon"
                    data-shows-type={fileType}
                    class={phone.isOn ? PHONE_ROW_BUTTON : ROW_BUTTON}
                    aria-label={label}
                    onclick={() => {
                      void show(fileType, types);
                    }}
                  >
                    {#if phone.isOn}
                      <Icon name="eye" size={PHONE_ICON_SIZE} />
                    {:else}
                      <Eye size={BUTTON_ICON_SIZE} aria-hidden="true" />
                    {/if}
                  </Button>
                {/snippet}
              </Tooltip>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
</GroupedGround>
