export const STEP_TOAST_ROOM = "--step-toast-room";

const STEP_FOOT = `var(${STEP_TOAST_ROOM}, 0px)`;

export const ABOVE_STEP_FOOT = `calc(max(${STEP_FOOT}, var(--spacing-safe-bottom)) + var(--spacing-md))`;

/** An Android phone's notice stands 16px over the buttons, 8 of them the foot's own. */
export const ABOVE_ANDROID_BUTTONS = `max(calc(${STEP_FOOT} + var(--spacing-sm)), calc(var(--spacing-safe-bottom) + var(--spacing-lg)))`;
