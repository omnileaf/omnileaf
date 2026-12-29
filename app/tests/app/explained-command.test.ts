import { expect, test } from "vitest";

import { runExplained } from "./explained-command.ts";

const LONG_ENOUGH_MS = 30_000;
const TOO_SHORT_MS = 200;

function runNode(script: string, timeout = LONG_ENOUGH_MS): Promise<string> {
  return runExplained(process.execPath, ["-e", script], { timeout });
}

test("answers with what a command printed", async () => {
  await expect(runNode("console.log('booted')")).resolves.toBe("booted\n");
});

test("tells the exit code and everything a failed command printed", async () => {
  const failed = runNode(
    "console.log('app.omnileaf: 4321'); console.error('Invalid device'); process.exitCode = 149",
  );

  await expect(failed).rejects.toThrow(
    /^Command failed: .*\nexit code 149\nstdout: app\.omnileaf: 4321\nstderr: Invalid device$/su,
  );
});

test("tells when our own time limit ended a command, and what it had printed by then", async () => {
  const stopped = runExplained(
    "sh",
    ["-c", "echo waiting for the Simulator; exec sleep 30"],
    { timeout: 1000 },
  );

  await expect(stopped).rejects.toThrow(
    /\nstopped by our time limit of 1 s with SIGTERM\nstdout: waiting for the Simulator\nstderr: nothing$/u,
  );
});

test("tells a signal from elsewhere apart from our own time limit", async () => {
  const ended = runNode("process.kill(process.pid, 'SIGKILL')");

  await expect(ended).rejects.toThrow(
    /\nended by SIGKILL, not by our time limit\nstdout: nothing\nstderr: nothing$/u,
  );
});

test("tells why a command could not start", async () => {
  const missing = runExplained("no-such-command", [], {
    timeout: TOO_SHORT_MS,
  });

  await expect(missing).rejects.toThrow(
    /\nENOENT\nstdout: nothing\nstderr: nothing$/u,
  );
});

test("keeps what the launch looks at on the error", async () => {
  await expect(
    runNode("console.error('refused'); process.exitCode = 4"),
  ).rejects.toMatchObject({ code: 4, killed: false, stderr: "refused\n" });
  await expect(
    runNode("setInterval(() => {}, 1000)", TOO_SHORT_MS),
  ).rejects.toMatchObject({ killed: true, signal: "SIGTERM" });
});

test("quotes only the end of a long output", async () => {
  const failed = runNode(
    "process.stdout.write('first line' + '.'.repeat(100_000) + 'last line'); process.exitCode = 1",
  );

  await expect(failed).rejects.toThrow(
    /\nstdout: the last 4000 of 100019 characters: \.{3991}last line\nstderr: nothing$/u,
  );
});

test("tells when a command printed more than it may", async () => {
  const flooded = runExplained(
    process.execPath,
    ["-e", "process.stdout.write('x'.repeat(100_000))"],
    { timeout: LONG_ENOUGH_MS, maxBuffer: 1000 },
  );

  await expect(flooded).rejects.toThrow(
    /\nERR_CHILD_PROCESS_STDIO_MAXBUFFER\nstdout: x{1000}\nstderr: nothing$/u,
  );
});
