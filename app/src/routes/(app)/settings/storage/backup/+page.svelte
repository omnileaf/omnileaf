<script lang="ts">
  import { refreshAll } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import LibraryBackup from "#lib/library-backup/LibraryBackup.svelte";
  import { getLibraryReturn } from "#lib/library/library-return.ts";
  import { navigateTo } from "#lib/navigation/navigate-to.ts";
  import { m } from "#lib/paraglide/messages.js";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";

  const libraryReturn = getLibraryReturn();

  function refreshLibrary(): void {
    libraryReturn.forgetForChosenListing();
    void refreshAll().catch(reportFailure);
  }

  function relink(): void {
    void navigateTo(resolve("/(app)/settings/library"), { refreshAll: true });
  }
</script>

<SectionHeading
  title={m.library_backup_title()}
  parent={{ route: "/(app)/settings/storage", title: m.storage_title() }}
/>
<LibraryBackup onRestored={refreshLibrary} onRelink={relink} />
