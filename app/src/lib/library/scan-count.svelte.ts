import { useRamp } from "#lib/hooks/use-ramp.svelte.ts";
import { m } from "#lib/paraglide/messages.js";

import type { ScanStep } from "./scan-step";

const SHARE_OF_GAP_PER_STEP = 3;

/** Eases the books found so far up rather than jumping, so it must be called while a component initialises. */
export function scanCount(step: () => ScanStep): {
  readonly label: string | undefined;
} {
  const isUncounted = $derived.by(() => {
    const current = step();
    return current.kind === "finding" && current.found === null;
  });
  const foundSoFar = $derived.by(() => {
    const current = step();
    return current.kind === "finding" ? (current.found ?? 0) : 0;
  });
  let foundShown = $state(0);

  $effect(() => {
    if (isUncounted) {
      foundShown = 0;
    }
  });

  const easing = useRamp({
    increment: () => {
      foundShown += Math.ceil(
        (foundSoFar - foundShown) / SHARE_OF_GAP_PER_STEP,
      );
    },
    canRamp: () => foundShown < foundSoFar,
    startDelay: 0,
    maxFrequency: 40,
    minFrequency: 16,
    rampUpTime: 500,
  });

  $effect(() => {
    if (foundShown < foundSoFar && !easing.active) {
      easing.start();
    }
  });

  $effect(() => easing.reset);

  const label = $derived.by(() => {
    const current = step();
    if (current.kind === "reading") {
      const read = readSoFar(current);
      return read === undefined ? undefined : m.library_scan_progress(read);
    }
    return !isUncounted && foundShown > 0
      ? m.library_scan_found_so_far({ found: foundShown })
      : undefined;
  });

  return {
    get label() {
      return label;
    },
  };
}

export function readSoFar(
  step: ScanStep,
): { scanned: number; total: number } | undefined {
  return step.kind === "reading" && step.scanned !== null && step.total !== null
    ? { scanned: step.scanned, total: step.total }
    : undefined;
}

export function scanFill(
  step: ScanStep,
): { value: number; max: number } | { value: null } {
  const read = readSoFar(step);
  return read === undefined
    ? { value: null }
    : { value: read.scanned, max: read.total };
}
