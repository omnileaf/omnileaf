<script lang="ts">
  import { ScrollText as Lucide, type LucideProps } from "@lucide/svelte/icons";

  import MaterialOnAndroid from "../MaterialOnAndroid.svelte";

  let props: LucideProps = $props();
</script>

<MaterialOnAndroid {...props} lucide={Lucide} name="scroll-text" />
