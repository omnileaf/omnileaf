<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { ROW_TITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import { IPHONE_SHEET_CARD } from "./iphone-sheet-look.ts";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";
  import {
    SESSION_DURATIONS,
    type SessionDuration,
    type SessionTimer,
  } from "./session-timer.svelte.ts";
  import SheetChoiceRow from "./SheetChoiceRow.svelte";
  import { SETTING_LABEL, SHEET_ROW_NOTE } from "./sheet-row-look.ts";

  let {
    timer,
    heading,
    control,
  }: {
    timer: SessionTimer;
    heading: string;
    control: SettingChoiceControl;
  } = $props();

  const id = $props.id();
  const isIos = currentPlatform() === "ios";
  const TIMER_ICON_SIZE = 20;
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
  const select = $derived({
    id: `${id}-duration`,
    disabled: isRunning,
    value: timer.duration,
    choices,
    onChoose: (duration: SessionDuration) => {
      timer.choose(duration);
    },
  });
</script>

{#snippet actionButton(
  variant: "primary" | "secondary",
  label: string,
  onclick: () => void,
)}
  <Button
    type="button"
    {variant}
    class="flex-1 min-block-native-target"
    {onclick}
  >
    {label}
  </Button>
{/snippet}

{#snippet timeLeft()}
  <Progress
    aria-label={m.reader_session_remaining()}
    aria-valuetext={timeValue}
    value={timer.secondsLeft}
    max={timer.totalSeconds}
    track="continuous"
    class="*:transition-none!"
  />
{/snippet}

{#if control === "rows" && isIos}
  <section aria-labelledby="{id}-session" class={IPHONE_SHEET_CARD}>
    <h3 id="{id}-session" class={heading}>{m.reader_session_title()}</h3>
    <div class="flex flex-col gap-md px-list-row py-lg">
      <div class="flex flex-wrap items-center justify-between gap-x-md">
        <span class={ROW_TITLE_TYPE}>{m.reader_session_timer()}</span>
        <span
          aria-hidden="true"
          class="text-timer font-medium tracking-normal tabular-nums"
        >
          {clock}
        </span>
      </div>
      {@render timeLeft()}
    </div>
    <SheetChoiceRow {...select} label={m.reader_session_duration()} />
    <div
      class="flex flex-wrap gap-sm border-bs border-native-row-rule p-list-row"
    >
      {@render actionButton("primary", actions[timer.phase](), () => {
        timer.toggle();
      })}
      {@render actionButton("secondary", m.reader_session_reset(), () => {
        timer.reset();
      })}
    </div>
  </section>
{:else if control === "rows"}
  <section aria-labelledby="{id}-session" class="flex flex-col">
    <h3 id="{id}-session" class={heading}>{m.reader_session_title()}</h3>
    <div
      class="mbs-xs mbe-sm flex flex-col gap-md rounded-sheet-timer border border-border p-lg"
    >
      <div class="flex flex-wrap items-center justify-between gap-x-md">
        <span class="flex items-center gap-sm text-body tracking-normal">
          <Icon name="timer" size={TIMER_ICON_SIZE} />
          {m.reader_session_timer()}
        </span>
        <span
          aria-hidden="true"
          class="text-timer font-medium tracking-normal tabular-nums"
        >
          {clock}
        </span>
      </div>
      {@render timeLeft()}
    </div>
    <SheetChoiceRow {...select} label={m.reader_session_duration()} />
    <div class="flex flex-wrap items-center gap-xs pbs-md">
      <Button
        type="button"
        variant="primary"
        class="flex-1 min-block-native-target"
        onclick={() => {
          timer.toggle();
        }}
      >
        <Icon name={isRunning ? "pause" : "play"} />
        {actions[timer.phase]()}
      </Button>
      <Button
        type="button"
        variant="plain"
        class="min-block-native-target"
        onclick={() => {
          timer.reset();
        }}
      >
        {m.reader_session_reset()}
      </Button>
    </div>
    <p class={SHEET_ROW_NOTE}>{m.reader_session_stays_open()}</p>
  </section>
{:else}
  <section aria-labelledby="{id}-session" class="mbs-xl flex flex-col gap-sm">
    <h3 id="{id}-session" class={heading}>{m.reader_session_title()}</h3>
    <div class="flex flex-wrap items-baseline justify-between gap-x-md">
      <span class="text-small">{m.reader_session_timer()}</span>
      <span aria-hidden="true" class="text-body font-semibold tabular-nums">
        {clock}
      </span>
    </div>
    {@render timeLeft()}
    <div class="flex flex-wrap items-center justify-between gap-sm">
      <label id="{id}-label" for={select.id} class={SETTING_LABEL}>
        {m.reader_session_duration()}
      </label>
      <NativeSelect
        {...select}
        aria-labelledby="{id}-label"
        class="flex-1 max-inline-setting-control"
        usesAppMenu
        fieldClass="min-block-touch-target disabled:opacity-50"
        optionClass={TARGET}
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
{/if}
