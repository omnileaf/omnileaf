<script lang="ts">
  import { CircleCheck, FolderOpen, Leaf, TriangleAlert } from "@lucide/svelte";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { usesSetupPages } from "./setup-pages.ts";

  const CHECK_STROKE = 2.5;
  const SEAL =
    "M176.2 33.2a17.6 17.6 0 0 1 29.6 0l16.4 26c4.5 7.1 13.6 10 21.5 6.9l28.8-11.6c12-4.8 25 4.5 24 17.2l-2.3 30.6c-.6 8.4 5 16 13.3 18l30.2 7.3c12.6 3 17.5 18 9.2 27.9l-20.1 23.4a17 17 0 0 0 0 22.2l20 23.4a17.2 17.2 0 0 1-9.1 27.9l-30.2 7.3c-8.3 2-13.9 9.6-13.3 18l2.3 30.6c1 12.7-12 22-24 17.2l-28.8-11.6c-7.9-3.1-17-.2-21.5 6.9l-16.4 26a17.6 17.6 0 0 1-29.6 0l-16.4-26a17.6 17.6 0 0 0-21.5-6.9l-28.8 11.6c-12 4.8-25-4.5-24-17.2l2.3-30.6c.6-8.4-5-16-13.3-18l-30.2-7.3c-12.6-3-17.5-18-9.2-27.9l20.1-23.4a17 17 0 0 0 0-22.2l-20-23.4a17.2 17.2 0 0 1 9.1-27.9l30.2-7.3c8.3-2 13.9-9.6 13.3-18l-2.3-30.6c-1-12.7 12-22 24-17.2l28.8 11.6c7.9 3.2 17 .2 21.5-6.9z";

  let {
    isEmpty,
    isUnreadable = false,
  }: { isEmpty: boolean; isUnreadable?: boolean } = $props();

  const isSetupPage = usesSetupPages(currentPlatform());
  const android = new AndroidPhone();
</script>

{#if isSetupPage}
  <span
    aria-hidden="true"
    class={[
      "flex items-center justify-center pbe-xs block-setup-hero-icon inline-setup-hero-icon",
      isEmpty && "text-muted",
      isUnreadable && "text-warning",
      !isEmpty && !isUnreadable && "text-windows-success",
    ]}
  >
    {#if isUnreadable}
      <TriangleAlert class="block-setup-hero-icon inline-setup-hero-icon" />
    {:else if isEmpty}
      <FolderOpen class="block-setup-hero-icon inline-setup-hero-icon" />
    {:else}
      <CircleCheck class="block-setup-hero-icon inline-setup-hero-icon" />
    {/if}
  </span>
{:else if isEmpty}
  <span
    aria-hidden="true"
    class="flex items-center justify-center rounded-full bg-chip block-app-icon inline-app-icon android:max-medium:rounded-none android:max-medium:bg-transparent android:max-medium:text-native-on-button-plain android:max-medium:block-ready-icon android:max-medium:inline-ready-icon"
  >
    <FolderOpen class="block-ready-icon inline-ready-icon" />
  </span>
{:else}
  <span
    aria-hidden="true"
    class="relative inline-flex pe-ready-leaf-reach android:max-medium:mbe-sm android:max-medium:px-ready-seal-leaf-reach"
  >
    <span
      data-ready-seal
      class="relative flex items-center justify-center rounded-full bg-accent text-on-accent block-app-icon inline-app-icon motion-safe:animate-ready-grow android:max-medium:rounded-none android:max-medium:bg-transparent android:max-medium:block-ready-seal android:max-medium:inline-ready-seal android:max-medium:motion-safe:animate-ready-grow-spring"
    >
      <svg
        viewBox="0 0 380 380"
        class="absolute inset-none hidden fill-accent android:max-medium:block"
      >
        <path d={SEAL} />
      </svg>
      {#if android.isOn}
        <Icon
          name="check"
          class="relative block-ready-check inline-ready-check motion-safe:animate-ready-reveal"
        />
      {:else}
        <svg
          viewBox="0 0 24 24"
          class="relative fill-none stroke-current block-ready-check inline-ready-check"
        >
          <path
            d="M5 12.5l4.5 4.5L19 7.5"
            pathLength="1"
            stroke-dasharray="1"
            class="motion-safe:animate-ready-draw"
            stroke-width={CHECK_STROKE}
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      {/if}
    </span>
    <Leaf
      class="absolute inset-e-none -inset-bs-ready-leaf-lift origin-bottom-left text-accent block-ready-leaf inline-ready-leaf motion-safe:animate-ready-leaf rtl:origin-bottom-right android:max-medium:-inset-bs-ready-seal-leaf-lift"
    />
  </span>
{/if}
