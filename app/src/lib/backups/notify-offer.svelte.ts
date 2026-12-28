import type { commands, NotificationAccess } from "#lib/ipc/bindings.ts";

/** Work shorter than this is over before leaving the app is worth a thought. */
const WORTH_OFFERING_AFTER_MS = 5_000;

export type NotificationCommands = Pick<
  typeof commands,
  "notificationAccess" | "askForNotifications"
>;

/** The one way backups ask for notifications: a button under work that takes a while, until the system has been answered. */
export class NotifyOffer {
  isAsking = $state(false);
  #access: NotificationAccess | undefined = $state();
  #isLong = $state(false);

  constructor(private readonly notifications: NotificationCommands) {}

  get isShown(): boolean {
    return this.#isLong && this.#access === "notAsked";
  }

  /** Follows work from when it began until the returned function is called. */
  follow(beganAtMs: number): () => void {
    void this.#settle(this.notifications.notificationAccess());
    const timer = setTimeout(
      () => {
        this.#isLong = true;
      },
      beganAtMs + WORTH_OFFERING_AFTER_MS - Date.now(),
    );
    return () => {
      clearTimeout(timer);
      this.#isLong = false;
    };
  }

  async ask(): Promise<void> {
    if (this.isAsking) {
      return;
    }
    this.isAsking = true;
    try {
      await this.#settle(this.notifications.askForNotifications());
    } finally {
      this.isAsking = false;
    }
  }

  async #settle(
    answering: ReturnType<NotificationCommands["notificationAccess"]>,
  ): Promise<void> {
    const answer = await answering;
    if (answer.status === "error") {
      reportError(answer.error);
      return;
    }
    this.#access = answer.data;
  }
}
