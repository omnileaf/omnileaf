<script lang="ts" generics="Option extends string">
  import type { ComponentProps, Snippet } from "svelte";

  import ChoiceList from "./ChoiceList.svelte";
  import GroupedGround from "./GroupedGround.svelte";
  import SectionHeading from "./SectionHeading.svelte";

  type List = ComponentProps<typeof ChoiceList<Option>>;

  let {
    title,
    parent,
    options,
    labels,
    hints,
    chosen,
    onChoose,
    children,
  }: Required<ComponentProps<typeof SectionHeading>> &
    Pick<List, "options" | "labels" | "hints" | "chosen" | "onChoose"> & {
      children?: Snippet;
    } = $props();
</script>

<GroupedGround>
  <SectionHeading {title} {parent} />
  <div class="mbs-pane-gap flex flex-col gap-xl ios:max-medium:mbs-sm">
    <ChoiceList {options} {labels} {hints} {chosen} {onChoose} label={title} />
    {@render children?.()}
  </div>
</GroupedGround>
