<script lang="ts">
  import { ExternalLink, Settings } from "@lucide/svelte";

  import {
    ROW_FOCUS_RING,
    ROW_SUBTITLE_MUTED_TYPE,
    ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    IOS_GROUP,
    IOS_NOTE,
    IOS_PLATE,
    IOS_PRESSED_ROW,
    IOS_ROW,
    IOS_TWO_LINE_ROW,
    IOS_WRAPPING_ROW,
    IOS_WRAPPING_WORDS,
  } from "#lib/settings/ios-group-look.ts";
  import IosGroup from "#lib/settings/IosGroup.svelte";
  import RowLead from "#lib/settings/RowLead.svelte";

  import { type PermissionRow, STATE_LABELS } from "./permission-row.ts";

  const ICON_SIZE = 22;
  const LINK_ICON_SIZE = 16;

  let {
    rows,
    settingsLabel,
    onOpenSettings,
  }: {
    rows: readonly PermissionRow[];
    settingsLabel: string | undefined;
    onOpenSettings: () => Promise<void>;
  } = $props();
</script>

<div class="mbs-pane-gap flex flex-col gap-xl ios:max-medium:mbs-sm">
  <div class={[IOS_GROUP, "gap-lg"]}>
    <p class={IOS_NOTE}>{m.permissions_intro()}</p>
    <ul
      data-settings-group
      aria-label={m.permissions_title()}
      class={IOS_PLATE}
    >
      {#each rows as row (row.label)}
        <li class={["flex items-center", IOS_ROW, IOS_TWO_LINE_ROW]}>
          <RowLead
            icon={row.icon}
            iconName={row.iconName}
            size={ICON_SIZE}
            tile=""
          />
          <span
            class={[
              "flex flex-1 items-center gap-x-md min-inline-none",
              IOS_WRAPPING_ROW,
            ]}
          >
            <span class={["flex flex-1 flex-col", IOS_WRAPPING_WORDS]}>
              <span class={ROW_TITLE_TYPE}>{row.label}</span>
              {#if row.description !== undefined}
                <span class={ROW_SUBTITLE_MUTED_TYPE}>{row.description}</span>
              {/if}
            </span>
            {#if row.state !== undefined}
              <span data-slot="state" class="text-footnote text-muted">
                {STATE_LABELS[row.state]()}
              </span>
            {/if}
          </span>
        </li>
      {/each}
    </ul>
  </div>
  {#if settingsLabel !== undefined}
    <IosGroup>
      <button
        type="button"
        class={[
          "flex items-center text-start inline-full",
          IOS_ROW,
          IOS_PRESSED_ROW,
          ROW_FOCUS_RING,
        ]}
        onclick={onOpenSettings}
      >
        <RowLead icon={Settings} iconName="settings" size={ICON_SIZE} tile="" />
        <span class={["flex-1 min-inline-none", ROW_TITLE_TYPE]}>
          {settingsLabel}
        </span>
        <ExternalLink
          size={LINK_ICON_SIZE}
          aria-hidden="true"
          class="shrink-0 text-muted"
        />
      </button>
    </IosGroup>
  {/if}
</div>
