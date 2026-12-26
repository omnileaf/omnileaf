<script lang="ts">
  let { shape }: { shape: keyof typeof SHAPES } = $props();

  const SHAPES = {
    check: "M1.697 6.561 5.232 10.096 12.303 3.025",
    dash: "M2 7H12",
  } as const;
  const SIZE = 14;
  const STROKE = 2;
</script>

<svg
  aria-hidden="true"
  width={SIZE}
  height={SIZE}
  viewBox="0 0 {SIZE} {SIZE}"
  fill="none"
  stroke="currentColor"
  stroke-width={STROKE}
>
  <path d={SHAPES[shape]} />
</svg>
