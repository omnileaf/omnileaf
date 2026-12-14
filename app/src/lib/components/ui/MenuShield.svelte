<script lang="ts">
  /** bits-ui's context-menu trigger and some of the app's controls set `pointer-events: auto`, which takes a press through the body's lock under an open menu, so this layer takes every outside press and keeps the browser's own menu away from a right-click. */
  function onlyClosesTheMenu(event: MouseEvent): void {
    event.preventDefault();
  }

  let isPressed = $state(false);
</script>

<div
  data-menu-shield
  data-pressed={isPressed ? "" : undefined}
  aria-hidden="true"
  class="pointer-events-auto fixed inset-none z-menu touch-none"
  onpointerdown={() => {
    isPressed = true;
  }}
  oncontextmenu={onlyClosesTheMenu}
></div>
