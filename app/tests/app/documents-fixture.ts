import { randomUUID } from "node:crypto";

import { adbShell } from "./android-settings.ts";

const SHARED_DOCUMENTS = "/sdcard/Documents";

export interface DocumentsFixture {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly remove: () => Promise<void>;
}

type FixtureLabel = "Omnileaf E2E" | "Omnileaf Home Test";

export async function createDocumentsFixture(
  label: FixtureLabel,
): Promise<DocumentsFixture> {
  const id = randomUUID();
  const name = `${label} ${id}`;
  const path = `${SHARED_DOCUMENTS}/${name}`;
  await adbShell("mkdir", `'${path}'`);
  return {
    id,
    name,
    path,
    remove: async () => {
      await adbShell("rm", "-rf", `'${path}'`);
    },
  };
}

export async function withDocumentsFixture(
  label: FixtureLabel,
  use: (fixture: DocumentsFixture) => Promise<void>,
): Promise<void> {
  const fixture = await createDocumentsFixture(label);
  try {
    await use(fixture);
  } finally {
    await fixture.remove();
  }
}
