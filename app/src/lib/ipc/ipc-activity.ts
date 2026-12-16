const INTERNALS = "__TAURI_INTERNALS__";
const CHANNEL_PREFIX = "__CHANNEL__:";
const COUNTED = Symbol("commandsCounted");

export interface CommandActivity {
  readonly pending: number;
  readonly isCounting: boolean;
  /** Counts again from nothing, leaving out commands sent before; false where there is no bridge to watch, so nothing can be counted. */
  startAfresh(): boolean;
}

/** A command counted in one round leaves that round's count when answered, never a later round's. */
class Counted implements CommandActivity {
  pending = 0;
  round = 0;
  constructor(
    public isCounting: boolean,
    private readonly canCount = isCounting,
  ) {}

  sent(): () => void {
    const { round } = this;
    this.pending += 1;
    let isAnswered = false;
    return () => {
      if (!isAnswered && round === this.round) {
        this.pending -= 1;
      }
      isAnswered = true;
    };
  }

  startAfresh(): boolean {
    if (!this.canCount) {
      return false;
    }
    this.round += 1;
    this.pending = 0;
    this.isCounting = true;
    return true;
  }
}

function isRecord(value: unknown): value is Record<PropertyKey, unknown> {
  return typeof value === "object" && value !== null;
}

function isChannel(value: unknown): boolean {
  if (!isRecord(value) || typeof value.toJSON !== "function") {
    return false;
  }
  const serialised: unknown = (value.toJSON as () => unknown)();
  return (
    typeof serialised === "string" && serialised.startsWith(CHANNEL_PREFIX)
  );
}

/** A command handed a channel streams its answers through it and stays open for as long as it is watched, so it is never a read still on its way. */
function streams(args: readonly unknown[]): boolean {
  const [, commandArgs] = args;
  return isRecord(commandArgs) && Object.values(commandArgs).some(isChannel);
}

function wrapsInvoke(
  internals: Record<PropertyKey, unknown>,
  counted: Counted,
): boolean {
  const invoke = internals.invoke as (...args: unknown[]) => unknown;
  const wrapped = (...args: unknown[]): unknown => {
    if (streams(args)) {
      return invoke.apply(internals, args);
    }
    const answered = counted.sent();
    let answer: Promise<unknown>;
    try {
      answer = Promise.resolve(invoke.apply(internals, args));
    } catch (error) {
      answer = Promise.reject(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
    return answer.finally(answered);
  };
  return Reflect.set(internals, "invoke", wrapped);
}

interface Posted {
  readonly callback?: unknown;
  readonly error?: unknown;
}

function postedOf(message: unknown): Posted | undefined {
  try {
    const parsed: unknown =
      typeof message === "string" ? JSON.parse(message) : message;
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** Android's web view seals the command bridge, so there each command is counted as its message goes out and uncounted when its answer or failure is delivered. */
function wrapsPostMessage(
  target: object,
  internals: Record<PropertyKey, unknown>,
  counted: Counted,
): boolean {
  const ipc: unknown = Reflect.get(target, "ipc");
  const { callbacks } = internals;
  if (
    !isRecord(ipc) ||
    typeof ipc.postMessage !== "function" ||
    !(callbacks instanceof Map)
  ) {
    return false;
  }
  const post = ipc.postMessage as (message: unknown) => void;
  const answers = callbacks as Map<unknown, (value: unknown) => void>;
  const postMessage = (message: unknown): void => {
    const posted = postedOf(message);
    const isStream =
      typeof message === "string" && message.includes(CHANNEL_PREFIX);
    if (posted === undefined) {
      counted.isCounting = false;
    } else if (!isStream) {
      const ids = [posted.callback, posted.error].filter((id) =>
        answers.has(id),
      );
      if (ids.length < 2) {
        counted.isCounting = false;
      } else {
        const answered = counted.sent();
        for (const id of ids) {
          const deliver = answers.get(id);
          answers.set(id, (value) => {
            answered();
            deliver?.(value);
          });
        }
      }
    }
    post.call(ipc, message);
  };
  return Reflect.set(target, "ipc", { ...ipc, postMessage });
}

/** Counts the commands still waiting for an answer by wrapping the bridge every command goes through, so a screenshot can wait until each list the screen asked for has arrived. */
export function countCommandsIn(target: object): CommandActivity {
  const internals: unknown = Reflect.get(target, INTERNALS);
  if (!isRecord(internals) || typeof internals.invoke !== "function") {
    return new Counted(false);
  }
  const already = internals[COUNTED];
  if (already instanceof Counted) {
    return already;
  }
  const counted = new Counted(true);
  if (
    !wrapsInvoke(internals, counted) &&
    !wrapsPostMessage(target, internals, counted)
  ) {
    return new Counted(false);
  }
  Reflect.set(internals, COUNTED, counted);
  return counted;
}
