export interface ProgressLock {
  readonly savedPage: number | undefined;
  readonly onToggle: (isOn: boolean) => void;
}
