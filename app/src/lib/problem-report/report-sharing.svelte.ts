import type {
  commands,
  IpcError,
  IpcErrorCode,
  ReportTime,
  SavedProblemReport,
  SentProblemReport,
} from "#lib/ipc/bindings.ts";
import { localDayOf } from "#lib/history/local-date.ts";

const SECONDS_AN_HOUR = 3600;
const SECONDS_A_MINUTE = 60;

/** The moment a report is saved on the device's own clock, which names the file so each report of a day has a name of its own. */
export function reportTimeOf(at: Date): ReportTime {
  return {
    day: localDayOf(at),
    secondOfDay:
      at.getHours() * SECONDS_AN_HOUR +
      at.getMinutes() * SECONDS_A_MINUTE +
      at.getSeconds(),
  };
}

export type ShareBackend = Pick<
  typeof commands,
  | "sendProblemReport"
  | "copyProblemReport"
  | "openProblemReportIssue"
  | "saveProblemReport"
  | "saveProblemReportWithScreenshot"
>;

export type ShareWay = "send" | "github" | "copy" | "save";

export type Shared =
  | { readonly way: "send"; readonly sent: SentProblemReport }
  | { readonly way: "github" }
  | { readonly way: "copy" }
  | { readonly way: "save"; readonly saved: SavedProblemReport };

export interface ShareFailure {
  readonly way: ShareWay;
  readonly code: IpcErrorCode;
}

interface ShareRequest {
  readonly now: ReportTime;
  readonly replyTo: string | null;
  readonly screenshotId: string | null;
}

type Outcome =
  { status: "ok"; data: Shared } | { status: "error"; error: IpcError };

type Answer<Data> =
  { status: "ok"; data: Data } | { status: "error"; error: IpcError };

function sharedAs<Data>(
  answer: Answer<Data>,
  shared: (data: Data) => Shared,
): Outcome {
  return answer.status === "ok"
    ? { status: "ok", data: shared(answer.data) }
    : answer;
}

function replyAddress(typed: string): string | null {
  const address = typed.trim();
  return address === "" ? null : address;
}

const WAYS = {
  send: async (backend, { replyTo }) =>
    sharedAs(await backend.sendProblemReport(replyTo), (sent) => ({
      way: "send",
      sent,
    })),
  github: async (backend) =>
    sharedAs(await backend.openProblemReportIssue(), () => ({
      way: "github",
    })),
  copy: async (backend) =>
    sharedAs(await backend.copyProblemReport(), () => ({ way: "copy" })),
  save: async (backend, { now, screenshotId }) => {
    const saved =
      screenshotId === null
        ? await backend.saveProblemReport(now)
        : await backend.saveProblemReportWithScreenshot(now, screenshotId);
    return sharedAs(saved, (report) => ({ way: "save", saved: report }));
  },
} satisfies Record<
  ShareWay,
  (backend: ShareBackend, request: ShareRequest) => Promise<Outcome>
>;

export class ReportSharing {
  replyTo = $state("");
  failure: ShareFailure | undefined = $state();

  constructor(
    private readonly backend: ShareBackend,
    private readonly now: () => ReportTime,
    private readonly onShared: (shared: Shared) => void,
    private readonly screenshotId: () => string | null = () => null,
  ) {}

  async share(way: ShareWay): Promise<void> {
    this.failure = undefined;
    const outcome = await WAYS[way](this.backend, {
      now: this.now(),
      replyTo: replyAddress(this.replyTo),
      screenshotId: this.screenshotId(),
    });
    if (outcome.status === "error") {
      this.failure = { way, code: outcome.error.code };
      return;
    }
    this.onShared(outcome.data);
  }
}
