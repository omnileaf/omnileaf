<script lang="ts">
  import { Check } from "@lucide/svelte";
  import { Dialog } from "bits-ui";
  import type { Snippet } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    ANDROID_DIALOG_TITLE,
    CONTENT_DIALOG_PAGE,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    ROW_SUBTITLE_MUTED_TYPE,
    ROW_SUBTITLE_TYPE,
    ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import {
    RadioGroup,
    RadioGroupItem,
  } from "#lib/components/ui/radio-group/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import type { LibraryFolder } from "#lib/ipc/bindings.ts";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { marksAndroidPhoneActionRow } from "#lib/notices/toast-room.ts";
  import DialogPageBar from "#lib/page/DialogPageBar.svelte";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { AndroidPhone } from "./android-phone.svelte.ts";
  import {
    folderReadingOrder,
    type FolderReadingOrder,
    saveFolderReadingOrder,
  } from "./folder-reading-order.ts";
  import FolderWell from "./FolderWell.svelte";

  let {
    folder,
    name,
    onClose,
    onSave,
    onCloseAutoFocus,
  }: {
    folder: LibraryFolder["id"];
    name: string;
    onClose: () => void;
    onSave: () => void;
    onCloseAutoFocus: (event: Event) => void;
  } = $props();

  const choices = [
    "global",
    "automatic",
    "rightToLeft",
    "leftToRight",
    "longStrip",
  ] as const;
  const title = {
    global: m.folder_order_global,
    automatic: m.folder_order_automatic,
    rightToLeft: m.folder_order_manga,
    leftToRight: m.folder_order_comics,
    longStrip: m.folder_order_vertical,
  };
  const detail = {
    global: m.folder_order_global_hint,
    automatic: m.folder_order_automatic_hint,
    rightToLeft: m.folder_order_manga_hint,
    leftToRight: m.folder_order_comics_hint,
    longStrip: m.folder_order_vertical_hint,
  };
  const icons = {
    global: "settings",
    automatic: "sparkles",
    rightToLeft: "arrow-left",
    leftToRight: "arrow-right",
    longStrip: "arrow-down",
  } as const satisfies Record<FolderReadingOrder, IconName>;
  const CHECK_SIZE = 18;
  const CHOICE_ICON_SIZE = 24;
  const PANEL =
    "inset-none m-auto flex flex-col overflow-hidden rounded-panel text-foreground fade-motion shadow-dialog block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit";
  const androidPhone = new AndroidPhone();
  const isAndroid = currentPlatform() === "android";
  let choice: FolderReadingOrder = $derived(
    folderReadingOrder(folder) ?? "global",
  );

  function save(): void {
    if (choice !== (folderReadingOrder(folder) ?? "global")) {
      saveFolderReadingOrder(folder, choice);
    }
    onSave();
  }
</script>

<Dialog.Root
  open={true}
  onOpenChange={(open) => {
    if (!open) onClose();
  }}
>
  <ModalContent
    wideClass={isAndroid
      ? `${PANEL} border-none bg-dialog`
      : `${PANEL} gap-lg border border-dialog-edge bg-card p-sheet-inline linux:bg-dialog`}
    phoneLook={androidPhone.isOn ? "dialog" : "drawer"}
    phoneClass={androidPhone.isOn
      ? CONTENT_DIALOG_PAGE
      : "gap-lg rounded-ss-confirm-sheet rounded-se-confirm-sheet px-sheet-inline pbe-page-bottom max-block-dialog-limit"}
    onDismiss={onClose}
    {onCloseAutoFocus}
  >
    {#if isAndroid}
      {#if androidPhone.isOn}
        <DialogPageBar title={m.folder_order_title()} onBack={onClose} />
      {/if}
      <div
        class={[
          "flex flex-1 flex-col gap-md overflow-auto min-block-none",
          androidPhone.isOn ? "px-lg pbs-sm" : "px-xl pbs-xl",
        ]}
      >
        {#if !androidPhone.isOn}
          <DialogTitle class="mbe-xs {ANDROID_DIALOG_TITLE}">
            {m.folder_order_title()}
          </DialogTitle>
        {/if}
        <FolderWell title={name} />
        <Dialog.Description class={ROW_SUBTITLE_MUTED_TYPE}>
          {m.folder_order_intro()}
        </Dialog.Description>
        {@render choiceList(
          `flex flex-col gap-xs ${androidPhone.isOn ? "" : "-mx-md"}`,
          rowChoice,
        )}
        <NoticeRoom />
      </div>
      <div
        {@attach marksAndroidPhoneActionRow}
        class={[
          "flex flex-none flex-col pbs-lg",
          androidPhone.isOn
            ? "px-lg pbe-native-sheet-foot-bottom"
            : "px-xl pbe-xl",
        ]}
      >
        <Button variant="primary" size="large" onclick={save}>
          {m.folder_order_done()}
        </Button>
      </div>
    {:else}
      <DialogTitle
        class="text-dialog-title font-bold max-medium:text-sheet-title"
      >
        {m.folder_order_title()}
      </DialogTitle>
      <div class="overflow-auto min-block-none">
        <div class="flex flex-col gap-md">
          <FolderWell title={name} />
          <Dialog.Description class="text-dialog-body text-muted">
            {m.folder_order_intro()}
          </Dialog.Description>
          {@render choiceList("flex flex-col gap-xs p-xs", outlinedChoice)}
        </div>
        <NoticeRoom />
      </div>
      <div
        {@attach marksAndroidPhoneActionRow}
        class="flex flex-wrap justify-end gap-sm"
      >
        <Button look="dialog-secondary" onclick={onClose}>
          {m.library_cancel()}
        </Button>
        <Button look="dialog-primary" onclick={save}>
          {m.folder_order_save()}
        </Button>
      </div>
    {/if}
  </ModalContent>
</Dialog.Root>

{#snippet choiceList(
  className: string,
  row: Snippet<[option: FolderReadingOrder]>,
)}
  <RadioGroup
    options={choices}
    chosen={choice}
    onChoose={(value: FolderReadingOrder) => {
      choice = value;
    }}
    aria-label={m.folder_order_title()}
    class={className}
  >
    {#each choices as option (option)}
      {@render row(option)}
    {/each}
  </RadioGroup>
{/snippet}

{#snippet outlinedChoice(option: FolderReadingOrder)}
  <RadioGroupItem
    value={option}
    class="flex items-center justify-between gap-sm rounded-control border border-border px-md py-xs text-start min-block-touch-target aria-checked:border-accent aria-checked:bg-well"
  >
    <span class="flex flex-col">
      <span class="text-body font-semibold">{title[option]()}</span>
      <span class="text-footnote text-muted">{detail[option]()}</span>
    </span>
    {#if choice === option}
      <Check
        size={CHECK_SIZE}
        aria-hidden="true"
        class="shrink-0 text-accent"
      />
    {/if}
  </RadioGroupItem>
{/snippet}

{#snippet rowChoice(option: FolderReadingOrder)}
  <RadioGroupItem
    value={option}
    class={[
      "flex items-center gap-lg rounded-android-md px-md text-start text-foreground min-block-touch-target aria-checked:bg-accent-soft aria-checked:text-on-accent-soft",
      androidPhone.isOn ? "py-md" : "py-sm",
    ]}
  >
    <Icon name={icons[option]} size={CHOICE_ICON_SIZE} class="shrink-0" />
    <span class="flex flex-1 flex-col min-inline-none">
      <span class={ROW_TITLE_TYPE}>{title[option]()}</span>
      <span class={[ROW_SUBTITLE_TYPE, choice !== option && "text-muted"]}>
        {detail[option]()}
      </span>
    </span>
    {#if choice === option}
      <Icon name="circle-check" size={CHOICE_ICON_SIZE} class="shrink-0" />
    {:else}
      <span
        aria-hidden="true"
        class="flex shrink-0 p-2xs block-xl inline-xl *:flex-1 *:rounded-full *:border-2 *:border-accent"
      >
        <span></span>
      </span>
    {/if}
  </RadioGroupItem>
{/snippet}
