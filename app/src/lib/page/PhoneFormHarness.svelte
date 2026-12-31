<script lang="ts">
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";

  import { takePhoneForm, WindowWidth } from "./breakpoints";

  const phoneForm = takePhoneForm();
  const width = new WindowWidth();
  const phone = new AndroidPhone();
</script>

<div
  data-width={width.current}
  data-on-tablet={phone.isTablet}
  class="max-medium:text-center medium:text-start large:text-end"
  {...phoneForm}
></div>
