import { expect, test } from "vitest";

import { freezeState, isFrozen, wasReadLately } from "./app-freeze.ts";

function processesDump(frozen: boolean, lastRead = "-9s118ms"): string {
  return `ACTIVITY MANAGER RUNNING PROCESSES (dumpsys activity processes)
  *APP* UID 10144 ProcessRecord{eb0db0e 9925:app.example/u0a144}
    dir=/data/app/base.apk publicDir=/data/app/base.apk data=/data/user/0/app.example
    oom adj: max=1001 curRaw=700 setRaw=700 cur=700 set=700
    curProcState=15 mRepProcState=15 setProcState=15 lastStateTime=-1s749ms
    lastTopTime=-1s749ms
    lastProviderTime=${lastRead}
    hasPendingCompaction=false    isFreezeExempt=false isPendingFreeze=false isFrozen=${String(frozen)}
    earliestFreezableTimeMs=-1m22s717ms

  Process OOM control (29 total, non-act at 5, non-svc at 5):
    Proc # 1: prev   b/ /LAST ------  t: 0 9925:app.example/u0a144 (recent-provider)
        oom: max=1001 curRaw=700 setRaw=700 cur=700 set=700

  mPreviousProcess: ProcessRecord{7729bd0 1061:com.example.other/u0a112}

  Process LRU list (sorted by oom_adj, 29 total, non-act at 5, non-svc at 5):
    Proc # 1: prev   b/ /LAST ------  t: 0 9925:app.example/u0a144 (recent-provider)

  mPreviousProcess: ProcessRecord{7729bd0 1061:com.example.other/u0a112}
`;
}

test("tells whether Android froze the app", () => {
  expect(isFrozen(processesDump(true))).toBe(true);
  expect(isFrozen(processesDump(false))).toBe(false);
});

test("names what keeps the app awake, once each", () => {
  expect(freezeState(processesDump(false))).toBe(
    [
      "oom adj: max=1001 curRaw=700 setRaw=700 cur=700 set=700",
      "curProcState=15 mRepProcState=15 setProcState=15 lastStateTime=-1s749ms",
      "lastTopTime=-1s749ms",
      "lastProviderTime=-9s118ms",
      "hasPendingCompaction=false    isFreezeExempt=false isPendingFreeze=false isFrozen=false",
      "earliestFreezableTimeMs=-1m22s717ms",
      "Proc # 1: prev   b/ /LAST ------  t: 0 9925:app.example/u0a144 (recent-provider)",
      "mPreviousProcess: ProcessRecord{7729bd0 1061:com.example.other/u0a112}",
    ].join("\n"),
  );
});

test("says when the app has no process", () => {
  expect(freezeState("  mHomeProcess: none\n")).toBe("no process");
});

test.each([
  ["-884ms", true],
  ["-9s118ms", true],
  ["-19s999ms", true],
  ["-20s884ms", false],
  ["-1m2s3ms", false],
  ["-1h0m0s1ms", false],
])("takes a read %s ago as lately: %s", (lastRead, lately) => {
  expect(wasReadLately(processesDump(false, lastRead))).toBe(lately);
});

test("takes an app nothing read from as not read lately", () => {
  expect(wasReadLately("  *APP* UID 10144 ProcessRecord{eb0db0e}\n")).toBe(
    false,
  );
});

test("goes by the latest read of the app's processes", () => {
  expect(
    wasReadLately(
      processesDump(false, "-40s0ms") + processesDump(false, "-3s0ms"),
    ),
  ).toBe(true);
});
