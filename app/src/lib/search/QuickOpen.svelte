<script lang="ts">
  import { Search } from "@lucide/svelte";
  import { Command, Dialog } from "bits-ui";
  import { untrack } from "svelte";

  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { DialogContent } from "#lib/components/ui/dialog/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { InputGroup } from "#lib/components/ui/input-group/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { isPointer } from "#lib/page/platform.ts";
  import {
    type ChapterHit,
    commands,
    type HistoryEntry,
    type LibrarySeries,
    type MissingFolder,
    type Platform,
    SEARCH_MAX_CHARS,
  } from "#lib/ipc/bindings.ts";
  import type { FolderFinder } from "#lib/library/folder-finder.svelte.ts";
  import { marksBooksNotConnected } from "#lib/library/not-connected.ts";
  import { openOnceOverlaysAreLeft } from "#lib/navigation/overlay-back.ts";
  import {
    isAndroidTabletUpright,
    keepOwnForm,
  } from "#lib/page/breakpoints.ts";
  import InlineProblem from "#lib/library/InlineProblem.svelte";
  import { failureTitleOf } from "#lib/notices/notice-failure.ts";
  import {
    type FilterCondition,
    NEW_LIBRARY_LISTING,
  } from "#lib/library/library-listing.ts";
  import { browserPreferenceStore } from "#lib/preferences/stored-preference.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import type { BookId } from "#lib/reader/opened-book.ts";

  import { isComposing } from "./composition";
  import {
    LIBRARY_STATES,
    libraryStatesMatching,
    PLACES,
    placesMatching,
  } from "./places";
  import { type Choice, choiceKey } from "./quick-open-choice";
  import { quickOpenShortcutLabel } from "./quick-open-shortcut";
  import QuickOpenKeys from "./QuickOpenKeys.svelte";
  import QuickOpenOption from "./QuickOpenOption.svelte";
  import type { QuickOpenState } from "./quick-open-state.svelte";
  import { RecentSearches } from "./recent-searches.svelte";
  import { searchQuery } from "./search-route";

  interface Group {
    readonly name: "continue" | "recent" | "series" | "chapters" | "actions";
    readonly label: string;
    readonly choices: readonly Choice[];
    readonly start: number;
  }

  const ownForm = keepOwnForm();
  const android = new AndroidPhone();
  const isUpright = $derived(isAndroidTabletUpright());
  const hasNoEscapeKey = $derived(android.isOn || isUpright);
  const SERIES_SHOWN = 6;
  const UNFINISHED_SHOWN = 2;
  const RECENT_SHOWN = 3;
  const SETTINGS_PLACE = PLACES.find(
    (place) => place.route === "/(app)/settings",
  );
  const CHAPTERS_SHOWN = 3;
  const SEARCH_ICON_SIZE = 20;
  const LINUX_SEARCH_ICON_SIZE = 16;

  let {
    platform,
    quickOpen,
    isSidebarHidden,
    usesStandIns,
    finder,
    missingFolders,
    onListingChosen,
  }: {
    platform: Platform;
    quickOpen: QuickOpenState;
    isSidebarHidden: boolean;
    usesStandIns: boolean;
    finder: Pick<FolderFinder, "find" | "findFrom">;
    missingFolders: readonly MissingFolder[];
    onListingChosen: () => void;
  } = $props();

  const textScale = new TextScale();
  const isLinux = $derived(platform === "linux");
  const marksAway = $derived(marksBooksNotConnected(platform));
  let searchFailure = $state<string | undefined>();

  let text = $state("");
  let isAnswered = $state(true);
  let series: readonly LibrarySeries[] = $state([]);
  let chapters: readonly ChapterHit[] = $state([]);
  let unfinished: readonly HistoryEntry[] = $state([]);
  let awayBooks: ReadonlyMap<string, MissingFolder> = $state(new Map());
  let recent: readonly string[] = $state([]);
  let selectedKey = $state("");
  let latestSearch = 0;

  const id = $props.id();
  const listboxId = `${id}-results`;
  const nothingFoundId = `${id}-nothing-found`;

  function groupsOf(
    named: readonly Pick<Group, "name" | "label" | "choices">[],
  ): Group[] {
    let start = 0;
    return named
      .filter((group) => group.choices.length > 0)
      .map((group) => {
        const placed = { ...group, start };
        start += group.choices.length;
        return placed;
      });
  }

  const groups: readonly Group[] = $derived.by(() => {
    if (text.trim() === "") {
      return groupsOf([
        {
          name: "continue",
          label: m.quick_open_continue(),
          choices: unfinished.map((entry): Choice => ({
            kind: "continue",
            entry,
          })),
        },
        {
          name: "recent",
          label: m.quick_open_recent(),
          choices: (usesStandIns ? [] : recent).map((searched): Choice => ({
            kind: "search",
            text: searched,
            isRecent: true,
          })),
        },
        {
          name: "actions",
          label: m.quick_open_actions(),
          choices: [
            ...LIBRARY_STATES.map((one): Choice => ({
              kind: "showLibrary",
              state: one.state,
            })),
            ...(SETTINGS_PLACE === undefined
              ? []
              : [{ kind: "place" as const, place: SETTINGS_PLACE }]),
            ...(marksAway
              ? missingFolders.map((missing): Choice => ({
                  kind: "findFolder",
                  missing,
                }))
              : []),
          ],
        },
      ]);
    }
    return groupsOf([
      {
        name: "series",
        label: m.quick_open_series(),
        choices: series.map((one): Choice => ({ kind: "series", series: one })),
      },
      {
        name: "chapters",
        label: m.quick_open_chapters(),
        choices: chapters.map((hit): Choice => ({ kind: "chapter", hit })),
      },
      {
        name: "actions",
        label: m.quick_open_actions(),
        choices: [
          ...libraryStatesMatching(text, getLocale()).map((one): Choice => ({
            kind: "showLibrary",
            state: one.state,
          })),
          ...placesMatching(text, getLocale()).map((place): Choice => ({
            kind: "place",
            place,
          })),
          { kind: "search", text: text.trim(), isRecent: false },
        ],
      },
    ]);
  });
  const choices = $derived(groups.flatMap((group) => group.choices));
  const findsNothing = $derived(
    isAnswered &&
      text.trim() !== "" &&
      choices.every((choice) => choice.kind === "search"),
  );
  const active = $derived(
    Math.max(
      0,
      choices.findIndex((choice) => choiceKey(choice) === selectedKey),
    ),
  );

  $effect(() => {
    if (quickOpen.isOpen) {
      untrack(showWithNothingTyped);
    }
  });

  function showWithNothingTyped(): void {
    text = "";
    isAnswered = true;
    series = [];
    chapters = [];
    clearFailedSearch();
    recent = new RecentSearches(browserPreferenceStore()).entries
      .slice(0, RECENT_SHOWN)
      .map((entry) => entry.text);
    selectFirstChoice();
    latestSearch += 1;
    void loadUnfinished();
  }

  async function loadUnfinished(): Promise<void> {
    const page = await commands.readingHistory(null, { kind: "unfinished" });
    const shown =
      page.status === "ok" ? page.data.entries.slice(0, UNFINISHED_SHOWN) : [];
    awayBooks =
      marksAway && missingFolders.length > 0
        ? await awayFoldersOf(shown)
        : new Map();
    unfinished = shown;
    if (text === "") {
      selectFirstChoice();
    }
  }

  async function awayFoldersOf(
    entries: readonly HistoryEntry[],
  ): Promise<ReadonlyMap<string, MissingFolder>> {
    const looked = await Promise.all(
      entries.map(async ({ book }) => {
        const missing = await awayFolderOf(book);
        return missing === undefined ? undefined : ([book, missing] as const);
      }),
    );
    return new Map(looked.filter((away) => away !== undefined));
  }

  async function awayFolderOf(
    book: BookId,
  ): Promise<MissingFolder | undefined> {
    const missing = await commands.bookMissingFolder(book);
    return missing.status === "ok" ? (missing.data ?? undefined) : undefined;
  }

  function isAway(choice: Choice): boolean {
    switch (choice.kind) {
      case "continue":
        return awayBooks.has(choice.entry.book);
      case "series":
        return marksAway && !choice.series.isConnected;
      case "chapter":
        return marksAway && choice.hit.file.kind === "notConnected";
      case "place":
      case "search":
      case "showLibrary":
      case "findFolder":
        return false;
    }
  }

  function findFolderOf(choice: Choice): void {
    if (choice.kind === "continue") {
      const missing = awayBooks.get(choice.entry.book);
      if (missing !== undefined) {
        finder.find(missing);
      }
    } else if (choice.kind === "series") {
      void finder.findFrom(commands.seriesMissingFolder(choice.series.id));
    } else if (choice.kind === "chapter") {
      void finder.findFrom(commands.bookMissingFolder(choice.hit.book));
    }
  }

  async function showLibrary(state: FilterCondition): Promise<void> {
    const kept = await commands.libraryListing();
    const listing = kept.status === "ok" ? kept.data : NEW_LIBRARY_LISTING;
    await commands.setLibraryListing({
      ...listing,
      filter: { ...NEW_LIBRARY_LISTING.filter, [state]: "only" },
    });
    onListingChosen();
    await goto(resolve("/(app)"));
  }

  function clearFailedSearch(): void {
    searchFailure = undefined;
  }

  async function lookFor(typed: string): Promise<void> {
    text = typed;
    selectedKey = "";
    series = [];
    chapters = [];
    const search = ++latestSearch;
    const isBlank = typed.trim() === "";
    isAnswered = isBlank;
    if (isBlank) {
      clearFailedSearch();
      selectFirstChoice();
      return;
    }
    const wanted = { text: typed, filter: NEW_LIBRARY_LISTING.filter };
    const [page, titled] = await Promise.all([
      commands.librarySearch(null, wanted, "titlesOnly"),
      isLinux ? commands.librarySearchChapters(wanted, null) : undefined,
    ]);
    if (!quickOpen.isOpen || search !== latestSearch) {
      return;
    }
    if (page.status === "error") {
      searchFailure = failureTitleOf(page.error, m.search_failed());
      return;
    }
    clearFailedSearch();
    series = page.data.series
      .slice(0, SERIES_SHOWN)
      .map((found) => found.series);
    chapters =
      titled?.status === "ok" ? titled.data.hits.slice(0, CHAPTERS_SHOWN) : [];
    isAnswered = true;
    selectFirstChoice();
  }

  function optionId(choice: Choice): string {
    return `${id}-option-${choiceKey(choice)}`;
  }

  function activeDescendant(props: unknown): string | undefined {
    if (typeof props !== "object" || props === null) {
      return undefined;
    }
    const value = (props as Record<string, unknown>)["aria-activedescendant"];
    return typeof value === "string" ? value : undefined;
  }

  function selectFirstChoice(): void {
    selectedKey = choices[0] === undefined ? "" : choiceKey(choices[0]);
  }

  function readBook(book: BookId): void {
    openOnceOverlaysAreLeft(() => goto(resolve("/read/[book]", { book })));
  }

  /** Reads on in a series, or shows its page where the book to read next is away. */
  async function openSeries({ id, continuesFrom }: LibrarySeries) {
    const mayBeAway = marksAway && missingFolders.length > 0;
    if (
      continuesFrom === null ||
      (mayBeAway && (await awayFolderOf(continuesFrom)) !== undefined)
    ) {
      await goto(resolve("/(app)/series/[id]", { id }));
      return;
    }
    readBook(continuesFrom);
  }

  function choose(choice: Choice | undefined): void {
    if (choice === undefined) {
      return;
    }
    quickOpen.close();
    if (isAway(choice)) {
      findFolderOf(choice);
      return;
    }
    switch (choice.kind) {
      case "series":
        void openSeries(choice.series);
        return;
      case "place":
        void goto(resolve(choice.place.route));
        return;
      case "continue":
        readBook(choice.entry.book);
        return;
      case "chapter":
        readBook(choice.hit.book);
        return;
      case "search":
        void goto(resolve(`/(app)/search${searchQuery(choice.text)}`));
        return;
      case "showLibrary":
        void showLibrary(choice.state);
        return;
      case "findFolder":
        finder.find(choice.missing);
        return;
    }
  }

  /** Two books of one series would read alike in one line without their own names. */
  function namesBook(choice: Choice): boolean {
    return (
      choice.kind === "continue" &&
      unfinished.filter(({ series }) => series === choice.entry.series).length >
        1
    );
  }

  function groupStartFrom(step: 1 | -1): number {
    const current = groups.findLastIndex((group) => group.start <= active);
    const next = (current + step + groups.length) % groups.length;
    return groups[next]?.start ?? 0;
  }

  function keyDownInInput(event: KeyboardEvent): void {
    if (isComposing(event)) {
      event.stopPropagation();
      return;
    }
    switch (event.key) {
      case "Tab": {
        if (choices.length === 0) {
          return;
        }
        const nextChoice = choices[groupStartFrom(event.shiftKey ? -1 : 1)];
        if (nextChoice === undefined) {
          return;
        }
        selectedKey = choiceKey(nextChoice);
        event.preventDefault();
        event.stopPropagation();
        break;
      }
      case "Enter":
        if (!isAnswered) {
          event.preventDefault();
          event.stopPropagation();
        }
        break;
      case "Home":
      case "End":
        event.stopPropagation();
        break;
      default:
        return;
    }
  }

  function type(event: Event & { currentTarget: HTMLInputElement }): void {
    void lookFor(event.currentTarget.value);
  }
</script>

<Dialog.Root
  bind:open={
    () => quickOpen.isOpen,
    (open: boolean) => {
      if (!open) {
        quickOpen.close();
      }
    }
  }
>
  <DialogContent
    aria-label={m.quick_open_title()}
    overlayClass={platform === "macos" || platform === "android"
      ? "bg-transparent"
      : undefined}
    class={[
      "inset-none mx-auto flex flex-col overflow-hidden rounded-dialog border border-border bg-card text-foreground fade-motion shadow-dialog block-fit max-inline-full android:rounded-android-xl android:border-0 android:bg-android-container-high linux:rounded-panel linux:border-transparent linux:bg-dialog",
      isUpright
        ? "inset-bs-quick-open-top-upright inline-quick-open-upright max-block-quick-open-height-upright"
        : "inset-bs-quick-open-top inline-quick-open max-block-dialog-limit linux:max-block-quick-open-limit linux:desktop-shell:inset-s-sidebar-desktop linux:desktop-shell:inline-auto linux:desktop-shell:max-inline-quick-open linux:sidebar-hidden:inset-s-sidebar-hidden",
    ]}
    data-sidebar-hidden={isSidebarHidden || undefined}
    {...ownForm}
  >
    <Command.Root
      label={m.quick_open_title()}
      shouldFilter={false}
      loop
      vimBindings={false}
      bind:value={selectedKey}
      class="flex flex-col min-block-none"
    >
      <InputGroup
        class={[
          "border-be px-lg",
          isUpright
            ? "shrink-0 gap-lg border-android-outline min-block-quick-open-field"
            : "gap-label border-border block-quick-open-field linux:shrink-0 linux:gap-md linux:block-auto linux:min-block-quick-open-field",
        ]}
      >
        {#if isUpright}
          <Icon name="search" class="shrink-0" />
        {:else}
          <Search
            size={isLinux ? LINUX_SEARCH_ICON_SIZE : SEARCH_ICON_SIZE}
            aria-hidden="true"
            class="shrink-0"
          />
        {/if}
        <Command.Input value={text} maxlength={SEARCH_MAX_CHARS} autofocus>
          {#snippet child({ props })}
            <Input
              {...props}
              aria-label={m.quick_open_field()}
              placeholder={hasNoEscapeKey || isPointer(platform)
                ? m.quick_open_field()
                : undefined}
              aria-labelledby={undefined}
              aria-expanded={choices.length > 0}
              aria-controls={listboxId}
              aria-describedby={nothingFoundId}
              aria-activedescendant={choices.length > 0
                ? activeDescendant(props)
                : undefined}
              maxlength={SEARCH_MAX_CHARS}
              value={text}
              class={isUpright
                ? "text-body tracking-quick-open-row"
                : "text-quick-open linux:text-body"}
              oninput={type}
              onkeydown={keyDownInInput}
            />
          {/snippet}
        </Command.Input>
        {#if !hasNoEscapeKey && !isLinux}
          <Kbd aria-hidden="true">{m.search_escape_key()}</Kbd>
        {/if}
      </InputGroup>
      <Command.List
        id={listboxId}
        aria-label={m.quick_open_results()}
        class={[
          "overflow-y-auto",
          !isUpright && "max-block-quick-open-results",
          choices.length > 0 &&
            (isUpright ? "py-sm" : "p-sm linux:p-setting-card"),
        ]}
      >
        <Command.Viewport
          class={["flex flex-col", !isUpright && "gap-2xs linux:gap-none"]}
        >
          {#each groups as group (group.name)}
            {const headingId = $derived(`${id}-${group.name}`)}
            <Command.Group value={group.name}>
              <Command.GroupHeading
                id={headingId}
                class={[
                  "pbe-xs text-overline font-bold tracking-overline text-muted uppercase android:text-caption android:font-medium android:normal-case desktop:text-caption desktop:font-medium desktop:tracking-normal desktop:normal-case linux:desktop:py-setting-card",
                  isUpright
                    ? "px-lg pbs-sm android:tracking-quick-open-group"
                    : "px-option-inline pbs-group-label-top android:tracking-normal",
                ]}
              >
                {group.label}
              </Command.GroupHeading>
              <Command.GroupItems
                class={[
                  "flex flex-col",
                  !isUpright && "gap-2xs linux:gap-none",
                ]}
              >
                {#each group.choices as choice (choiceKey(choice))}
                  <QuickOpenOption
                    id={optionId(choice)}
                    {choice}
                    isActive={choiceKey(choice) === selectedKey}
                    {usesStandIns}
                    isNotConnected={isAway(choice)}
                    isOneLine={isUpright}
                    isTextLarge={textScale.isLarge}
                    words={text}
                    namesBook={namesBook(choice)}
                    onChoose={() => {
                      choose(choice);
                    }}
                  />
                {/each}
              </Command.GroupItems>
            </Command.Group>
          {/each}
        </Command.Viewport>
      </Command.List>
    </Command.Root>
    {#if searchFailure !== undefined}
      <InlineProblem
        message={searchFailure}
        class="m-sm px-option-inline py-sm"
      />
    {/if}
    <p
      id={nothingFoundId}
      role="status"
      class={[
        "text-small text-muted",
        isUpright && "tracking-quick-open-note",
        findsNothing && "m-sm px-option-inline py-sm",
      ]}
    >
      {#if findsNothing}
        {m.search_nothing_called({ text: text.trim() })}
      {/if}
    </p>
    {#if isUpright}
      <footer
        class="shrink-0 border-bs border-android-outline px-lg py-sm text-label tracking-quick-open-note text-muted"
      >
        {[
          m.search_key_move(),
          m.search_key_next_group(),
          m.search_key_open(),
        ].join(" · ")}
      </footer>
    {:else if isLinux}
      <QuickOpenKeys />
    {:else}
      <footer
        class="flex items-center gap-lg border-bs border-border px-lg text-caption text-muted block-key-hints"
      >
        <span>{m.search_key_move()}</span>
        <span>
          {platform === "macos" ? m.search_key_open_mac() : m.search_key_open()}
        </span>
        <span>
          {platform === "macos"
            ? m.search_key_next_group_mac()
            : m.search_key_next_group()}
        </span>
        <span class="ms-auto">
          {m.quick_open_anywhere({
            shortcut: quickOpenShortcutLabel(platform),
          })}
        </span>
      </footer>
    {/if}
  </DialogContent>
</Dialog.Root>
