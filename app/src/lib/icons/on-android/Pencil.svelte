<script lang="ts">
  import { Pencil as Lucide, type LucideProps } from "@lucide/svelte/icons";

  import MaterialOnAndroid from "../MaterialOnAndroid.svelte";

  let props: LucideProps = $props();
</script>

<MaterialOnAndroid {...props} lucide={Lucide} name="pencil" />
