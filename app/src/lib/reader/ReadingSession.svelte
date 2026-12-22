<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import {
    SESSION_DURATIONS,
    type SessionDuration,
    type SessionTimer,
  } from "./session-timer.svelte.ts";

  let { timer, heading }: { timer: SessionTimer; heading: string } = $props();

  const id = $props.id();
  const SECONDS_PER_MINUTE = 60;
  const TARGET = "min-block-touch-target min-inline-touch-target";
  const number = new Intl.NumberFormat(getLocale());
  const clockDigits = new Intl.NumberFormat(getLocale(), {
    minimumIntegerDigits: 2,
    useGrouping: false,
  });

  const choices = $derived(
    SESSION_DURATIONS.map((value) => ({
      value,
      label: m.reader_session_minutes({ minutes: Number(value) }),
    })),
  );
  const minutes = $derived(Math.floor(timer.secondsLeft / SECONDS_PER_MINUTE));
  const seconds = $derived(timer.secondsLeft % SECONDS_PER_MINUTE);
  const clock = $derived(
    m.reader_session_clock({
      minutes: clockDigits.format(minutes),
      seconds: clockDigits.format(seconds),
    }),
  );
  const timeValue = $derived(
    m.reader_session_remaining_value({
      minutes: number.format(minutes),
      seconds: number.format(seconds),
    }),
  );
  const isRunning = $derived(timer.phase === "running");
  const actions = {
    ready: m.reader_session_start,
    running: m.reader_session_pause,
    paused: m.reader_session_resume,
    finished: m.reader_session_start,
  } satisfies Record<SessionTimer["phase"], () => string>;
</script>

<section aria-labelledby="{id}-session" class="mbs-xl flex flex-col gap-sm">
  <h3 id="{id}-session" class={heading}>{m.reader_session_title()}</h3>
  <div class="flex flex-wrap items-baseline justify-between gap-x-md">
    <span class="text-small">{m.reader_session_timer()}</span>
    <span aria-hidden="true" class="text-body font-semibold tabular-nums">
      {clock}
    </span>
  </div>
  <Progress
    aria-label={m.reader_session_remaining()}
    aria-valuetext={timeValue}
    value={timer.secondsLeft}
    max={timer.totalSeconds}
    track="continuous"
    class="*:transition-none!"
  />
  <div class="flex flex-wrap items-center justify-between gap-sm">
    <label id="{id}-label" for="{id}-duration" class="text-small font-medium">
      {m.reader_session_duration()}
    </label>
    <NativeSelect
      id="{id}-duration"
      aria-labelledby="{id}-label"
      class="flex-1 max-inline-setting-control"
      usesAppMenu
      disabled={isRunning}
      fieldClass="min-block-touch-target disabled:opacity-50"
      optionClass={TARGET}
      value={timer.duration}
      {choices}
      onChoose={(duration: SessionDuration) => {
        timer.choose(duration);
      }}
    />
  </div>
  <div class="flex flex-wrap gap-sm">
    <Button
      type="button"
      variant="primary"
      class={TARGET}
      onclick={() => {
        timer.toggle();
      }}
    >
      {actions[timer.phase]()}
    </Button>
    <Button
      type="button"
      variant="secondary"
      class={TARGET}
      onclick={() => {
        timer.reset();
      }}
    >
      {m.reader_session_reset()}
    </Button>
  </div>
</section>
