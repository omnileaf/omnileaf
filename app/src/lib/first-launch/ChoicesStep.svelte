<script lang="ts">
  import { Sun, SlidersHorizontal } from "@lucide/svelte";

  import ThemeChoice from "#lib/appearance/ThemeChoice.svelte";
  import type { AdultTreatment } from "#lib/ipc/bindings.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import WidthWording from "#lib/page/WidthWording.svelte";
  import { atEveryWidth, type WordingByWidth } from "#lib/page/wording.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getSmartFeatures } from "#lib/reader/smart-features.svelte.ts";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";

  import CoversChoice from "./CoversChoice.svelte";
  import OpenFilesChoice from "./OpenFilesChoice.svelte";
  import StepButton from "./StepButton.svelte";
  import type { DeviceKind } from "./device";
  import { usesSetupPages } from "./setup-pages.ts";
  import StepBadge from "./StepBadge.svelte";
  import StepFrame from "./StepFrame.svelte";
  import StepHeader from "./StepHeader.svelte";

  let {
    device,
    adultTreatment,
    onChooseAdult,
    onBack,
    onNext,
  }: {
    device: DeviceKind;
    adultTreatment: AdultTreatment;
    onChooseAdult: (treatment: AdultTreatment) => void;
    onBack: () => void;
    onNext: () => void;
  } = $props();

  const APPEARANCE_HELP = {
    phone: {
      onPhones: m.first_launch_choices_appearance_help_phone,
      fromMedium: m.first_launch_choices_appearance_help_tablet,
    },
    desktop: atEveryWidth(m.first_launch_choices_appearance_help_desktop),
  } satisfies Record<DeviceKind, WordingByWidth>;

  const appearanceHelp = $derived(APPEARANCE_HELP[device]);
  const isSetupPage = usesSetupPages(currentPlatform());
  const android = new AndroidPhone();
  const features = getSmartFeatures();
</script>

{#snippet appearanceHelpText()}
  <WidthWording wording={appearanceHelp} />
{/snippet}

<StepFrame step="choices" {onBack}>
  <StepHeader>
    {#snippet badge()}
      <StepBadge icon={SlidersHorizontal} />
    {/snippet}
    {m.first_launch_choices_title()}
    {#snippet lead()}
      {m.first_launch_choices_body()}
    {/snippet}
  </StepHeader>
  <div data-step-body class={isSetupPage ? "flex flex-col gap-xs" : "contents"}>
    <ThemeChoice
      title={m.first_launch_choices_appearance()}
      placement={isSetupPage ? "setup-row" : "first-launch"}
      icon={Sun}
      hint={appearanceHelpText}
    />
    <CoversChoice chosen={adultTreatment} onChoose={onChooseAdult} />
    {#if device === "desktop"}
      <OpenFilesChoice />
    {/if}
    {#if android.isOn}
      <SettingSwitch
        label={m.reader_learn_speed()}
        description={m.first_launch_choices_learn_speed_help()}
        isOn={features.learnsReadingSpeed}
        onToggle={() => {
          features.turn("learnsReadingSpeed", !features.learnsReadingSpeed);
        }}
        bleeds
      />
    {/if}
  </div>
  {#snippet actions()}
    <StepButton kind="primary" onclick={onNext}>
      {m.first_launch_continue()}
    </StepButton>
  {/snippet}
</StepFrame>
