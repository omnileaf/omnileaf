<script lang="ts">
  let { id }: { id: string } = $props();
</script>

<svg aria-hidden="true" class="absolute block-none inline-none">
  <filter
    {id}
    x="0"
    y="0"
    width="1"
    height="1"
    color-interpolation-filters="sRGB"
  >
    <feComponentTransfer>
      <feFuncA type="discrete" tableValues="1" />
    </feComponentTransfer>
  </filter>
</svg>
