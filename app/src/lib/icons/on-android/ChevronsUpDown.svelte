<script lang="ts">
  import { ChevronsUpDown as Lucide, type LucideProps } from "@lucide/svelte/icons";

  import MaterialOnAndroid from "../MaterialOnAndroid.svelte";

  let props: LucideProps = $props();
</script>

<MaterialOnAndroid {...props} lucide={Lucide} name="chevrons-up-down" />
