<script lang="ts">
  let {
    props,
    onChange,
  }: {
    props: Record<string, unknown>;
    onChange: (props: Record<string, unknown>) => void;
  } = $props();

  $effect.pre(() => {
    onChange(props);
  });
</script>
