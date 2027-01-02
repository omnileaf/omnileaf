<script lang="ts">
  import { TallCardShadow } from "#lib/components/ui/card/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const licensed = $derived(data.licensed);
</script>

<SettingsGround>
  <SectionHeading
    title={licensed.name}
    parent={{
      route: "/(app)/settings/about/licences",
      title: m.about_licences(),
    }}
  />
  <div
    class="mbs-pane-gap flex flex-col gap-xl ios:max-medium:mbs-sm android:mbs-none two-pane:max-inline-section"
  >
    <p
      class="text-label text-muted touch:max-medium:px-xs ios-grouped:px-lg ios-grouped:text-footnote"
    >
      {m.licence_summary({
        version: licensed.version,
        licence: licensed.licence,
      })}
    </p>
    {#each licensed.texts as licence, index (index)}
      <section class="flex flex-col gap-sm">
        <h2
          translate="no"
          class="text-footnote font-semibold text-muted touch:max-medium:px-xs ios-grouped:px-lg ios-grouped:text-native-row-title/native-row-title ios-grouped:font-native-tile-title ios-grouped:tracking-native-row-title"
        >
          {licence.licence}
        </h2>
        <TallCardShadow rows={licence.text.split("\n").length}>
          {#snippet children(shadow: string)}
            <p
              lang="en"
              dir="ltr"
              class={[
                "rounded-list border border-border bg-card p-lg text-footnote whitespace-pre-wrap select-text linux:border-0 ios-grouped:rounded-native-group ios-grouped:border-0 ios-grouped:bg-native-group",
                shadow,
              ]}
            >
              {licence.text}
            </p>
          {/snippet}
        </TallCardShadow>
      </section>
    {/each}
  </div>
</SettingsGround>
