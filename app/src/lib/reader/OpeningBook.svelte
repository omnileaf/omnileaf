<script lang="ts">
  import { afterNavigate } from "$app/navigation";
  import type { Platform } from "#lib/ipc/bindings.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { bookLiftFor } from "#lib/navigation/book-lift.ts";
  import { holdPhoneForm } from "#lib/page/phone-form.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { getBookPresence } from "./book-presence.svelte.ts";
  import BookBackNav from "./BookBackNav.svelte";
  import { READER_GROUNDS, SURFACE_THEMES } from "./page-surface.ts";
  import {
    type ReaderBackground,
    readerDefaults,
    readerSettings,
  } from "./reader-settings.svelte.ts";
  import { READER_ROUTE_ID } from "./reader-route.ts";
  import type { ReaderWayBack } from "./reader-way-back.ts";
  import { SPINNER_DELAY_MS } from "./show-when-slow.ts";

  const SERIES_ROUTE_ID = "/(app)/series/[id]";

  let {
    platform,
    wayBack,
    onBack,
  }: {
    platform: Platform;
    wayBack: ReaderWayBack;
    onBack: () => Promise<void>;
  } = $props();

  holdPhoneForm("turnedAndroidPhone");
  const bookPresence = getBookPresence();
  const bookLift = bookLiftFor(document);
  const phone = new AndroidPhone();
  const isAndroid = $derived(platform === "android");
  let ground: ReaderBackground = $state(readerDefaults().look.background);
  let isSlow = $state(false);

  /** The book's own settings are known only once it is open, so its ground is taken from the page it was opened on. */
  afterNavigate(({ from }) => {
    if (from?.route.id === READER_ROUTE_ID) {
      ground = bookPresence.ground ?? ground;
    } else if (from?.route.id === SERIES_ROUTE_ID) {
      ground = readerSettings(from.params?.id ?? "", phone).look.background;
    }
  });

  $effect(() => {
    const waiting = setTimeout(() => {
      isSlow = true;
    }, SPINNER_DELAY_MS);
    return () => {
      clearTimeout(waiting);
    };
  });

  $effect(() => {
    if (!isAndroid) {
      return;
    }
    bookPresence.androidStatusBarTheme = SURFACE_THEMES[ground];
    return () => {
      bookPresence.androidStatusBarTheme = null;
    };
  });
</script>

<main
  aria-busy="true"
  data-theme={isAndroid ? SURFACE_THEMES[ground] : undefined}
  class={[
    "flex flex-col gap-lg",
    isAndroid && ["fixed inset-none text-foreground", READER_GROUNDS[ground]],
  ]}
>
  {#if isAndroid}
    <div
      aria-hidden="true"
      class="pointer-events-none absolute inset-none z-behind"
      {@attach bookLift.holds}
    ></div>
  {/if}
  <BookBackNav place={null} {platform} {wayBack} {onBack} />
  <h1
    tabindex="-1"
    class={[
      "px-lg text-body",
      isAndroid &&
        "transition-opacity motion-reader:duration-fast-effects motion-reader:ease-effects",
      isAndroid && !isSlow && "opacity-0",
    ]}
  >
    {m.reader_opening_handed()}
  </h1>
</main>
