<script lang="ts">
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import type { SelectChoice } from "#lib/components/ui/select-menu/index.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { LINUX_SETTING_NAME } from "./setting-row-look.ts";
  import { FLUSH_BLEED } from "./android-flush-look.ts";
  import SettingChoiceRow from "./SettingChoiceRow.svelte";

  interface Props {
    readonly id?: string;
    readonly label: string;
    readonly options: readonly SelectChoice<string>[];
    readonly value: string;
    readonly onChoose: (value: string) => void;
  }

  let { id: fieldId, label, options, value, onChoose }: Props = $props();

  const android = androidListLook();
  const opensChoiceDialog = currentPlatform() === "android";
  const id = $props.id();
  const labelId = `${id}-label`;
</script>

{#if opensChoiceDialog}
  <SettingChoiceRow
    bleed={android.isOn ? FLUSH_BLEED : ""}
    title={label}
    value={options.find((option) => option.value === value)?.label ?? value}
    choices={options}
    chosen={value}
    {onChoose}
  />
{:else}
  <div
    data-setting-row
    class="flex flex-col gap-sm px-lg py-md linux:px-xl linux:py-setting-grid-pad desktop:medium:grid desktop:medium:grid-cols-setting-grid desktop:medium:items-center desktop:medium:gap-x-md desktop:medium:py-setting-grid-pad desktop:medium:min-block-setting-grid-row linux:desktop:medium:flex linux:desktop:medium:flex-row linux:desktop:medium:flex-wrap"
  >
    <span
      id={labelId}
      class={[
        "font-medium linux:medium:flex-1 linux:medium:min-inline-min",
        LINUX_SETTING_NAME,
      ]}
    >
      {label}
    </span>
    <NativeSelect
      {...fieldId === undefined ? {} : { id: fieldId }}
      aria-labelledby={labelId}
      {value}
      class="desktop:medium:inline-setting-control linux:desktop:medium:inline-auto linux:desktop:medium:max-inline-full linux:desktop:medium:min-inline-setting-control"
      fieldClass="touch:text-body touch:block-touch-target"
      choices={options}
      {onChoose}
    />
  </div>
{/if}
