export const MENU_ANCHOR_GAP_PX = 4;

export interface SelectChoice<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly disabled?: boolean;
}

export function choiceOf<Value extends string>(
  choices: readonly SelectChoice<Value>[],
  picked: string,
): SelectChoice<Value> | undefined {
  return choices.find((choice) => choice.value === picked);
}

export type SelectName =
  | { readonly "aria-label": string; readonly "aria-labelledby"?: undefined }
  | { readonly "aria-labelledby": string; readonly "aria-label"?: undefined };
