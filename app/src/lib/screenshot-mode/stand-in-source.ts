import { commands } from "#lib/ipc/bindings.ts";
import { CommandFailure } from "#lib/ipc/fake-backend.ts";

import type { StandInSource } from "./stand-in-numbers.ts";

export function standInSource(
  reportFailure: (error: unknown) => void,
): StandInSource {
  return {
    numbers: async (asked) => {
      const answered = await commands.standInNumbers([...asked]);
      if (answered.status === "error") {
        throw new CommandFailure(answered.error);
      }
      return answered.data;
    },
    reportFailure,
  };
}
