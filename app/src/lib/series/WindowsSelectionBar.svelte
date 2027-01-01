<script lang="ts">
  import {
    BookmarkMinus,
    BookmarkPlus,
    Ellipsis,
    Eye,
    EyeOff,
    ListChecks,
    Trash,
    X,
  } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type { ReadMark } from "#lib/ipc/bindings.ts";
  import { commandBarLook } from "#lib/page/command-bar-look.ts";
  import { reportsLeadingThatFit } from "#lib/page/leading-that-fit.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { BookmarkAction } from "./bookmark-toggle";

  const ICON_SIZE = 20;
  const MENU_ICON_SIZE = 16;
  const WITHOUT_LABEL = "max-expanded:min-inline-native-command-bar";
  const bar = commandBarLook("windows");

  let {
    count,
    onMark,
    bookmark,
    onDelete,
    onPickAll,
    onClear,
    element = $bindable(),
    countElement = $bindable(null),
    class: className,
  }: {
    count: number;
    onMark: (mark: ReadMark) => void;
    bookmark: BookmarkAction;
    onDelete: () => void;
    onPickAll?: (() => void) | undefined;
    onClear: () => void;
    element?: HTMLElement | undefined;
    countElement?: HTMLElement | null;
    class?: string | undefined;
  } = $props();

  const isNothingListed = $derived(count === 0);
  const commands = $derived([
    {
      id: "read",
      icon: Eye,
      label: m.series_mark_read(),
      act: () => {
        onMark("read");
      },
    },
    {
      id: "unread",
      icon: EyeOff,
      label: m.series_mark_unread(),
      act: () => {
        onMark("unread");
      },
    },
    {
      id: "bookmark",
      icon: bookmark.isBookmarking ? BookmarkPlus : BookmarkMinus,
      label: bookmark.isBookmarking
        ? m.series_bookmark()
        : m.series_remove_bookmark(),
      act: bookmark.onBookmark,
    },
  ]);
  let fitting = $state(0);
  const showsWhatFits = reportsLeadingThatFit((leading) => {
    fitting = leading;
  });
</script>

<div
  bind:this={element}
  role="group"
  aria-label={m.series_selection_toolbar()}
  class={["flex items-center gap-sm", className]}
>
  <p
    bind:this={countElement}
    tabindex="-1"
    class="text-body font-semibold min-inline-none"
    aria-live="polite"
  >
    {m.series_selected_books({ count })}
  </p>
  <div
    {@attach showsWhatFits}
    class="relative flex flex-1 items-center justify-end gap-sm min-inline-none"
  >
    {#each commands as { id, icon: CommandIcon, label, act }, index (id)}
      <Button
        type="button"
        look="command"
        disabled={isNothingListed}
        class={["whitespace-nowrap", index >= fitting && "invisible absolute"]}
        onclick={act}
      >
        <CommandIcon size={ICON_SIZE} aria-hidden="true" class={bar?.icon} />
        <span class={bar?.label}>{label}</span>
      </Button>
    {/each}
  </div>
  <DropdownMenu>
    <Tooltip label={m.series_selection_see_more()}>
      {#snippet child({ props: tip })}
        <DropdownMenuTrigger {...tip}>
          {#snippet child({ props })}
            <Button
              {...props}
              look="command"
              class={WITHOUT_LABEL}
              aria-label={m.series_selection_see_more()}
            >
              <Ellipsis size={ICON_SIZE} aria-hidden="true" class={bar?.icon} />
            </Button>
          {/snippet}
        </DropdownMenuTrigger>
      {/snippet}
    </Tooltip>
    <DropdownMenuContent to="main" align="end">
      {#each commands.slice(fitting) as { id, icon: CommandIcon, label, act } (id)}
        <DropdownMenuItem disabled={isNothingListed} onSelect={act}>
          <CommandIcon size={MENU_ICON_SIZE} aria-hidden="true" />
          {label}
        </DropdownMenuItem>
      {/each}
      {#if onPickAll !== undefined}
        <DropdownMenuItem onSelect={onPickAll}>
          <ListChecks size={MENU_ICON_SIZE} aria-hidden="true" />
          {m.series_select_all()}
        </DropdownMenuItem>
      {/if}
      <DropdownMenuItem disabled={isNothingListed} onSelect={onDelete}>
        <Trash size={MENU_ICON_SIZE} aria-hidden="true" />
        {m.library_delete()}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
  <Tooltip
    label={m.series_clear_selection()}
    keys={[m.series_escape_key()]}
    type="button"
    aria-label={m.series_clear_selection_with_key({
      key: m.series_escape_key(),
    })}
    aria-keyshortcuts="Escape"
    onclick={onClear}
  >
    {#snippet child({ props })}
      <Button {...props} look="command" class={WITHOUT_LABEL}>
        <X size={ICON_SIZE} aria-hidden="true" class={bar?.icon} />
      </Button>
    {/snippet}
  </Tooltip>
</div>
