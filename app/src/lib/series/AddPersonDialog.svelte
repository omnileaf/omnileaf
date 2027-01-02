<script lang="ts">
  import { Dialog } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    ACCENT_CONFIRM_FILL,
    alertLook,
    ANDROID_FIELD_DIALOG,
    CONTENT_DIALOG_PANEL,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import {
    OUTLINED_FIELD_CONTROL,
    OutlinedField,
    OutlinedSelect,
  } from "#lib/components/ui/outlined-field/index.ts";
  import type { SelectChoice } from "#lib/components/ui/select-menu/index.ts";
  import type { SeriesPerson } from "#lib/ipc/bindings.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { marksActionRow } from "#lib/notices/toast-room.ts";

  import type { AddingPerson } from "./adding-person.svelte.ts";
  import {
    ROLE_WORD_ORDER,
    type RoleWord,
    roleWordsWording,
  } from "./creator-role.ts";
  import { withPersonAdded } from "./person-chips.ts";

  const CONFIRM_LOOK =
    "aria-disabled:opacity-60 ios:max-medium:bg-native-button-primary ios:max-medium:text-native-on-button-primary ios:max-medium:hover:bg-native-button-primary ios:max-medium:active:bg-native-button-primary android:aria-disabled:text-native-on-control-disabled android:aria-disabled:opacity-100";
  const FIELD =
    "flex-none rounded-shadcn-control border border-field bg-input-fill px-md text-label shadow-raised linux:shadow-none block-pointer-button touch:text-body touch:block-touch-target ios:max-medium:rounded-full ios:max-medium:border-0 ios:max-medium:bg-native-button-secondary ios:max-medium:px-lg ios:max-medium:shadow-none ios:max-medium:block-native-button-large";
  const IOS_PHONE_SELECT =
    "touch:text-body touch:block-touch-target ios:max-medium:rounded-full ios:max-medium:border-0 ios:max-medium:bg-native-button-secondary ios:max-medium:ps-lg ios:max-medium:shadow-none ios:max-medium:block-native-button-large";
  const ANDROID_PANEL =
    "android:max-medium:inline-android-dialog-limit android:max-medium:overflow-y-auto android:medium:overflow-visible";
  const ROLE_CHOICES: readonly SelectChoice<RoleWord>[] = ROLE_WORD_ORDER.map(
    (word) => ({ value: word, label: roleWordsWording([word]) }),
  );

  let {
    adding,
    people,
    onPeople,
  }: {
    adding: AddingPerson;
    people: readonly SeriesPerson[];
    onPeople: (people: readonly SeriesPerson[]) => void;
  } = $props();

  const platform = currentPlatform();
  const look = alertLook(platform);
  const isOutlined = platform === "android";
  const isApple = platform === "ios";
  const id = $props.id();
  const nameId = `${id}-name`;
  const roleLabelId = `${id}-role`;

  const canAdd = $derived(adding.name.trim() !== "" && adding.word !== "");

  function add(): void {
    if (!canAdd || adding.word === "") {
      return;
    }
    const added = withPersonAdded(people, adding.name, adding.word);
    if (added !== people) {
      onPeople(added);
    }
    adding.close();
  }

  function chooseRole(chosen: RoleWord | ""): void {
    adding.word = chosen;
  }

  function typeName(event: Event & { currentTarget: HTMLInputElement }): void {
    adding.name = event.currentTarget.value;
  }

  function addOnEnter(event: KeyboardEvent): void {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      add();
    }
  }

  function focusAddButton(event: Event): void {
    if (adding.button?.isConnected === true) {
      event.preventDefault();
      adding.button.focus();
    }
  }
</script>

<Dialog.Root
  bind:open={
    () => adding.isOpen,
    (open: boolean) => {
      if (!open) {
        adding.close();
      }
    }
  }
>
  <ModalContent
    wideClass={cn(
      CONTENT_DIALOG_PANEL,
      look.surface,
      ANDROID_FIELD_DIALOG,
      ANDROID_PANEL,
    )}
    phoneLook="dialog"
    phoneClass={cn(
      CONTENT_DIALOG_PANEL,
      look.surface,
      ANDROID_FIELD_DIALOG,
      ANDROID_PANEL,
    )}
    phoneOverlayClass={look.scrim}
    wideOverlayClass={look.scrim}
    onDismiss={() => {
      adding.close();
    }}
    onCloseAutoFocus={focusAddButton}
  >
    <div class={cn("flex items-center gap-md", look.header)}>
      <DialogTitle
        class={cn(
          "text-dialog-title font-bold max-medium:text-sheet-title",
          look.title,
        )}
      >
        {m.edit_details_add_person()}
      </DialogTitle>
    </div>
    <div
      class={cn(
        "-m-sm flex flex-col gap-lg p-sm min-block-none ios:max-medium:overflow-y-auto android:max-medium:shrink-0",
        look.body,
      )}
    >
      {#if isOutlined}
        <OutlinedField
          label={m.edit_details_person_name()}
          labelFor={nameId}
          labelClass="bg-dialog"
          isEmpty={adding.name === ""}
        >
          <Input
            id={nameId}
            value={adding.name}
            oninput={typeName}
            onkeydown={addOnEnter}
            class={OUTLINED_FIELD_CONTROL}
          />
        </OutlinedField>
        <OutlinedSelect
          label={m.edit_details_person_role()}
          labelClass="bg-dialog"
          choices={ROLE_CHOICES}
          value={adding.word}
          placeholder={m.edit_details_choose_role()}
          makesRoom
          onChoose={chooseRole}
        />
      {:else}
        <div class="flex flex-col gap-md">
          <div class="flex flex-col gap-sm">
            <label
              for={nameId}
              class="text-detail font-medium ios:max-medium:sr-only"
            >
              {m.edit_details_person_name()}
            </label>
            <Input
              id={nameId}
              value={adding.name}
              placeholder={isApple ? m.edit_details_person_name() : undefined}
              oninput={typeName}
              onkeydown={addOnEnter}
              class={FIELD}
            />
          </div>
          <div class="flex flex-col gap-sm">
            <span
              id={roleLabelId}
              class="text-detail font-medium ios:max-medium:sr-only"
            >
              {m.edit_details_person_role()}
            </span>
            <NativeSelect
              aria-labelledby={roleLabelId}
              choices={ROLE_CHOICES}
              value={adding.word}
              placeholder={m.edit_details_choose_role()}
              fieldClass={IOS_PHONE_SELECT}
              onChoose={chooseRole}
            />
          </div>
        </div>
      {/if}
      <div
        class={cn("mbs-xs grid grid-cols-2 gap-sm", look.actions)}
        {@attach marksActionRow}
      >
        {#each look.actionOrder as action (action)}
          {#if action === "cancel"}
            <Button
              type="button"
              {...look.buttons.cancel}
              class={look.cancel}
              onclick={() => {
                adding.close();
              }}
            >
              {m.library_cancel()}
            </Button>
          {:else}
            <Button
              type="button"
              {...look.buttons.confirm}
              class={cn(ACCENT_CONFIRM_FILL, look.confirm, CONFIRM_LOOK)}
              aria-disabled={!canAdd || undefined}
              onclick={add}
            >
              {m.edit_details_add()}
            </Button>
          {/if}
        {/each}
      </div>
    </div>
  </ModalContent>
</Dialog.Root>
