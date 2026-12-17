<script lang="ts">
  import { CircleAlert } from "@lucide/svelte";

  import { Alert, AlertDescription, AlertTitle } from "./index.ts";
</script>

<Alert tone="warning" icon={CircleAlert} iconName="circle-alert">
  <AlertTitle>Sample Comics looks empty</AlertTitle>
  <AlertDescription>Nothing in your library changed.</AlertDescription>
</Alert>
