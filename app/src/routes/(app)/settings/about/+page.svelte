<script lang="ts">
  import { CurrentAboutLook } from "#lib/about/about-look.svelte.ts";
  import AboutFailures from "#lib/about/AboutFailures.svelte";
  import CopyVersionButton from "#lib/about/CopyVersionButton.svelte";
  import AboutPageRow from "#lib/about/AboutPageRow.svelte";
  import AppIcon from "#lib/first-launch/AppIcon.svelte";
  import { LinkOpening } from "#lib/about/link-opening.svelte.ts";
  import ProjectLinkRows from "#lib/about/ProjectLinkRows.svelte";
  import RowText from "#lib/about/RowText.svelte";
  import UpdateCheckRow from "#lib/about/UpdateCheckRow.svelte";
  import UpdateBanner from "#lib/updates/UpdateBanner.svelte";
  import UpdateNoticeRow from "#lib/updates/UpdateNoticeRow.svelte";
  import { Bug, FileText, Info, Send, Sparkles } from "@lucide/svelte";

  import { Item } from "#lib/components/ui/item/index.ts";
  import { DetailsCopying } from "#lib/copying/details-copying.svelte.ts";
  import { commands } from "#lib/ipc/bindings.ts";
  import { dateLocale } from "#lib/general/date-locale.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    offersUpdateCheck,
    updateCheckForApp,
  } from "#lib/updates/update-check.svelte.ts";
  import { yourReportsForDocument } from "#lib/problem-report/your-reports.svelte.ts";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";
  import { whatsNewRowHint } from "#lib/whats-new/about-row.ts";

  import { type AboutLook, ROW_LISTS } from "#lib/about/look.ts";
  import {
    buildDateText,
    builtOn,
    deviceNameOf,
    versionDetails,
  } from "#lib/about/version-line.ts";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const copying = new DetailsCopying(commands.copyVersionDetails);
  const opening = new LinkOpening(commands.openProjectLink);

  const yourReports = yourReportsForDocument();
  const updateCheck = updateCheckForApp();
  const built = builtOn(import.meta.env.VITE_BUILD_DATE);
  const versionLine = $derived(
    built === undefined
      ? m.app_version({ version: data.appInfo.version })
      : m.app_version_built({
          version: data.appInfo.version,
          date: buildDateText(built, dateLocale()),
        }),
  );
  const versionHint = $derived(
    versionDetails(
      data.appInfo.version,
      built,
      deviceNameOf(navigator.userAgent),
      dateLocale(),
    ),
  );
  const aboutLook = new CurrentAboutLook();
  const look: AboutLook = $derived(aboutLook.current);
  const whatsNewHint = $derived(
    whatsNewRowHint(data.appInfo.platform, data.whatsNew),
  );
</script>

<SettingsGround>
  <SectionHeading title={m.about_title()} />
  <div
    class={[
      "mbs-pane-gap flex flex-col ios:max-medium:mbs-sm android:mbs-none two-pane:max-inline-section",
      look === "android" ? "gap-none" : "gap-xl",
    ]}
  >
    {#if offersUpdateCheck(data.appInfo) && updateCheck.shownRelease !== undefined}
      <UpdateBanner
        checking={updateCheck}
        release={updateCheck.shownRelease}
        class={[look === "android" && "mbs-sm"]}
      />
    {/if}
    <div
      class={[
        "flex flex-col items-center text-center min-inline-none",
        look === "android" ? "gap-sm py-xl" : "gap-xs",
      ]}
    >
      <AppIcon
        isRound={look === "android"}
        class={look === "pane"
          ? "block-pane-app-icon inline-pane-app-icon"
          : [
              "block-app-icon inline-app-icon ios:max-medium:block-first-launch-app-icon-phone ios:max-medium:inline-first-launch-app-icon-phone",
              look === "android" && "mbe-sm",
            ]}
      />
      <h2
        class={[
          "wrap-anywhere",
          look === "android"
            ? "text-app-name font-regular"
            : [
                "mbs-xs font-bold",
                look === "phone" ? "text-app-name" : "text-group-title",
              ],
        ]}
      >
        {m.app_name()}
      </h2>
      <p
        class={[
          "text-muted select-text",
          look === "android"
            ? "text-native-row-subtitle"
            : "text-footnote linux:text-small",
        ]}
      >
        {versionLine}
      </p>
    </div>
    <div>
      <ul class={ROW_LISTS[look]}>
        {#if offersUpdateCheck(data.appInfo)}
          <UpdateCheckRow checking={updateCheck} {look} />
          <li>
            <SettingSwitch
              label={m.about_check_automatically()}
              description={m.about_check_automatically_help()}
              isOn={updateCheck.isAutomatic}
              onToggle={() => {
                void updateCheck.setAutomatic(!updateCheck.isAutomatic);
              }}
            />
          </li>
          <UpdateNoticeRow isAutomatic={updateCheck.isAutomatic} />
        {/if}
        {#if whatsNewHint !== undefined}
          <AboutPageRow
            route="/(app)/settings/about/whats-new"
            icon={Sparkles}
            iconName="sparkles"
            label={m.whats_new_title()}
            hint={whatsNewHint}
            {look}
          />
        {/if}
        <AboutPageRow
          route="/(app)/settings/about/report"
          icon={Bug}
          iconName="bug"
          label={m.about_report_problem()}
          hint={m.about_report_problem_hint()}
          {look}
        />
        {#if yourReports.reports.length > 0}
          <AboutPageRow
            route="/(app)/settings/about/reports"
            icon={Send}
            iconName="send"
            label={m.your_reports_title()}
            hint={m.your_reports_sent({ count: yourReports.reports.length })}
            {look}
          />
        {/if}
        <ProjectLinkRows
          {opening}
          sourceCode={data.appInfo.sourceCode}
          {look}
        />
        <AboutPageRow
          route="/(app)/settings/about/licences"
          icon={FileText}
          iconName="file-text"
          label={m.about_licences()}
          {look}
        />
        <Item look={look === "android" ? "row" : "about-version"}>
          {#snippet child({ props })}
            <li {...props}>
              <RowText
                icon={Info}
                iconName="info"
                label={m.about_version_details()}
                hint={versionHint}
                {look}
              />
              <CopyVersionButton {copying} {look} />
            </li>
          {/snippet}
        </Item>
      </ul>
      <AboutFailures {copying} {opening} />
    </div>
    <p
      class={[
        "text-center text-muted",
        look === "android"
          ? "pbs-sm text-native-row-subtitle"
          : "px-md text-footnote linux:text-small ios-grouped:px-lg",
      ]}
    >
      {m.about_licence()}
    </p>
  </div>
</SettingsGround>
