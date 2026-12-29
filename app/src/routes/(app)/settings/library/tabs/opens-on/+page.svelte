<script lang="ts">
  import { onMount } from "svelte";

  import { reportFailure } from "#lib/errors/report-failure.ts";
  import {
    commands,
    type LibraryCategory,
    type LibraryTab,
  } from "#lib/ipc/bindings.ts";
  import { listenForLibraryChanges } from "#lib/library/library-changes.ts";
  import { LibraryOpensOn } from "#lib/library/library-tab.svelte.ts";
  import { arrangedTabs, NEW_LIBRARY_TABS } from "#lib/library/library-tabs.ts";
  import {
    opensOnChoices,
    shownOpensOn,
  } from "#lib/library/opens-on-choices.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import ChoicePage from "#lib/settings/ChoicePage.svelte";

  interface Tabs {
    readonly kept: readonly LibraryTab[];
    readonly categories: readonly LibraryCategory[];
  }

  const opensOn = new LibraryOpensOn();
  const screenshotMode = getScreenshotMode();
  let tabs = $state.raw<Tabs | undefined>();
  const choices = $derived(
    tabs === undefined
      ? []
      : opensOnChoices(
          arrangedTabs(tabs.kept, tabs.categories),
          screenshotMode.isOn,
        ),
  );

  async function load(): Promise<void> {
    const [kept, categories] = await Promise.all([
      commands.libraryTabs(),
      commands.libraryCategories(),
    ]);
    tabs = {
      kept: kept.status === "ok" ? kept.data : NEW_LIBRARY_TABS,
      categories: categories.status === "ok" ? categories.data : [],
    };
  }

  onMount(() => {
    void load();
    return listenForLibraryChanges(() => {
      void load();
    }, reportFailure);
  });
</script>

<ChoicePage
  title={m.library_opens_on()}
  parent={{
    route: "/(app)/settings/library/tabs",
    title: m.library_tabs_title(),
  }}
  options={choices.map(({ value }) => value)}
  labels={Object.fromEntries(choices.map(({ value, label }) => [value, label]))}
  chosen={shownOpensOn(opensOn.choice, choices)}
  onChoose={(choice: string) => {
    opensOn.choose(choice);
  }}
/>
