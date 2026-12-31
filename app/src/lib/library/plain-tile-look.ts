/** Android's cover, title and line of a tile that can't be picked, the same in every window. */
export const ANDROID_PLAIN_TILE = {
  cover: "android:rounded-native-cover android:border-none",
  title:
    "android:text-native-tile-title/native-tile-title android:font-native-tile-title android:tracking-native-tile-title",
  line: "android:text-native-tile-meta/native-tile-meta android:font-native-tile-meta android:tracking-native-tile-meta",
} as const;
