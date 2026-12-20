<script lang="ts" module>
  export const VEIL_HOST = "isolate";
</script>

<script lang="ts">
  import { EyeOff } from "@lucide/svelte";

  import { m } from "#lib/paraglide/messages.js";

  const ICON_SIZE = 18;
  const ANDROID_PHONE_MARK =
    "android:max-medium:mbe-xs android:max-medium:block-auto android:max-medium:inline-auto";
  const ANDROID_PHONE_LABEL =
    "android:max-medium:text-native-tab-label/native-tab-label android:max-medium:font-native-tab-label android:max-medium:tracking-native-tab-label";
  const ANDROID_PHONE_HINT =
    "android:max-medium:text-native-count-badge/native-count-badge android:max-medium:font-medium android:max-medium:tracking-native-count-badge";

  let {
    onPointer,
    showsHint = true,
  }: { onPointer: boolean; showsHint?: boolean } = $props();
</script>

<span
  class="absolute inset-none flex flex-col items-center justify-center gap-xs bg-veil text-center text-foreground android:max-medium:z-veil android:max-medium:gap-none touch:max-medium:bg-native-veil touch:max-medium:text-native-on-veil"
>
  <span
    aria-hidden="true"
    class="flex items-center justify-center rounded-full bg-card shadow-card-rest block-veil-disc inline-veil-disc touch:max-medium:bg-transparent touch:max-medium:shadow-none {ANDROID_PHONE_MARK}"
  >
    <EyeOff
      size={ICON_SIZE}
      class="android:max-medium:block-veil-mark android:max-medium:inline-veil-mark"
    />
  </span>
  <span class="text-detail font-bold {ANDROID_PHONE_LABEL}">
    {m.library_adult_mark()}
  </span>
  {#if showsHint}
    <span
      aria-hidden="true"
      class="text-caption @max-cover-show:hidden {ANDROID_PHONE_HINT}"
    >
      {onPointer ? m.library_click_to_show() : m.library_tap_to_show()}
    </span>
  {/if}
</span>
