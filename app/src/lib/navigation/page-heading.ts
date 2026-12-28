export function focusPageHeading(options?: FocusOptions): void {
  document.querySelector<HTMLHeadingElement>("main h1")?.focus(options);
}

/** A field marked "quiet" takes the focus without a ring, for someone who left the page before by touch. */
export function focusArrival(options: FocusOptions): void {
  const field = document.querySelector<HTMLElement>(
    "main [data-arrival-focus]",
  );
  if (field === null) {
    focusPageHeading(options);
  } else {
    field.focus(
      field.dataset.arrivalFocus === "quiet"
        ? { ...options, focusVisible: false }
        : options,
    );
  }
}
