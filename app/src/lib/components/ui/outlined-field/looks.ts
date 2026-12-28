export const OUTLINED_FIELD_BOX =
  "group/outlined-field relative flex items-stretch rounded-native-outlined-field border border-native-button-outline-edge focus-within:border-accent min-block-native-outlined-field android:max-medium:focus-within:inset-ring android:max-medium:min-inline-android-field";

export const OUTLINED_FIELD_LABEL =
  "absolute inset-s-md inset-bs-none -translate-y-1/2 px-xs text-native-group-footer/native-group-footer tracking-native-group-footer text-muted";

/** Large text can need more room than the outline's edge gives a label, which then stands over the field instead. */
export const OUTLINED_FIELD_LABEL_ABOVE =
  "-translate-y-full field-rests:-translate-y-1/2";

export const OUTLINED_FIELD_LABEL_RESTS =
  "android:-ms-px android:transition-[inset-block-start,translate,font-size,line-height,letter-spacing] android:duration-fade android:ease-out field-rests:pointer-events-none field-rests:inset-bs-1/2 field-rests:inset-e-md field-rests:truncate field-rests:text-body field-rests:tracking-native-row-title";

export const OUTLINED_FIELD_LABEL_RESTS_AT_TOP =
  "field-rests:inset-bs-lg field-rests:translate-none android:max-medium:field-rests:inset-bs-android-field-lines";

export const OUTLINED_FIELD_CONTROL =
  "flex-1 appearance-none border-0 bg-transparent px-lg text-body shadow-none outline-none min-inline-none android:max-medium:tracking-native-row-title field-rests:placeholder:text-transparent";

export const OUTLINED_FIELD_MULTILINE_CONTROL = `${OUTLINED_FIELD_CONTROL} resize-none self-center rounded-none py-md android:max-medium:py-android-field-lines min-block-0 field-rests:field-sizing-fixed`;
