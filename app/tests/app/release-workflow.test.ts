import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import {
  jobSteps,
  ungatedSigningSteps,
} from "../../scripts/release-workflow.ts";

const WORKFLOW = readFileSync(
  new URL("../../../.github/workflows/release.yml", import.meta.url),
  "utf8",
).replaceAll("\r\n", "\n");

const IOS_SIGNING_INPUTS = {
  CERTIFICATE: "secrets.IOS_DISTRIBUTION_CERTIFICATE",
  CERTIFICATE_PASSWORD: "secrets.IOS_DISTRIBUTION_CERTIFICATE_PASSWORD",
  PROFILE: "secrets.IOS_PROVISIONING_PROFILE",
  API_ISSUER: "secrets.APPLE_API_ISSUER",
  API_KEY: "secrets.APPLE_API_KEY",
  API_KEY_P8: "secrets.APPLE_API_KEY_P8",
  TEAM: "vars.APPLE_TEAM_ID",
};

const DEMO_WORKFLOW = `jobs:
  demo:
    steps:
      - name: Check
        id: signing
        run: true
      - name: Sign
        run: true
`;

test("runs nothing in the iOS job after its secrets check unless the secrets are set", () => {
  expect(ungatedSigningSteps(WORKFLOW, "ios", "signing")).toEqual([]);
});

test("runs nothing in the Android job after its keystore check unless the keystore is set", () => {
  expect(ungatedSigningSteps(WORKFLOW, "android", "keystore")).toEqual([]);
});

test("reads the iOS signing secrets first in the check", () => {
  const firstReader = jobSteps(WORKFLOW, "ios").find(
    (step) => step.readsSecrets,
  );

  expect(firstReader?.id).toBe("signing");
});

test("checks all seven inputs before marking iOS signing configured", () => {
  const check = jobSteps(WORKFLOW, "ios").find((step) => step.id === "signing");
  const checksForMissingInput = Object.keys(IOS_SIGNING_INPUTS)
    .map((name) => `-z "$${name}"`)
    .join(" || ");

  for (const [name, expression] of Object.entries(IOS_SIGNING_INPUTS)) {
    expect(check?.text).toContain(
      `\n          ${name}: \${{ ${expression} }}\n`,
    );
  }
  expect(check?.text).toContain(
    `\n          if [[ ${checksForMissingInput} ]]; then\n`,
  );
});

test("waits for release notes before TestFlight and for all builds before drafting", () => {
  expect(WORKFLOW).toMatch(
    / {2}ios:\n {4}name: .*\n {4}needs: \[version, notes\]/u,
  );
  expect(WORKFLOW).toMatch(
    / {2}publish:\n {4}name: .*\n {4}needs: \[version, notes, desktop, android, ios\]/u,
  );
});

test("sets the Android package version from the full tag and numbers Play bundles by release run", () => {
  const steps = jobSteps(WORKFLOW, "android");
  const apk = steps.find((step) =>
    step.text.startsWith("name: Build the signed APK"),
  );
  const bundle = steps.find((step) =>
    step.text.startsWith("name: Build the signed Play bundle"),
  );

  const versionFromTag = "VERSION: ${{ needs.version.outputs.version }}";
  expect(apk?.text).toContain(versionFromTag);
  expect(apk?.text).toContain(
    "--arg version \"$VERSION\" '{version: $version}'",
  );
  expect(apk?.text).toContain('--features update-check --config "$config"');
  expect(bundle?.text).toContain(versionFromTag);
  expect(bundle?.text).toContain(
    '--arg version "$VERSION" --argjson code "$GITHUB_RUN_NUMBER"',
  );
  expect(bundle?.text).toContain("bundle: {android: {versionCode: $code}}");
  expect(bundle?.text).toContain(
    '--aab --target aarch64 armv7 --config "$config"',
  );
});

test("sets the iOS version from the tag and distinguishes TestFlight upload attempts", () => {
  const steps = jobSteps(WORKFLOW, "ios");
  const build = steps.find((step) =>
    step.text.startsWith("name: Build the signed app"),
  );

  expect(build?.text).toContain(
    "VERSION: ${{ needs.version.outputs.version }}",
  );
  expect(build?.text).toContain(
    '--arg version "${VERSION%%-*}" --arg build "$GITHUB_RUN_NUMBER.$GITHUB_RUN_ATTEMPT"',
  );
  expect(build?.text).toContain("bundle: {iOS: {bundleVersion: $build}}");
  expect(build?.text).toContain(
    '--export-method app-store-connect --config "$config"',
  );
});

test("fails when the signing check is absent", () => {
  const workflow = DEMO_WORKFLOW.replace("id: signing", "id: keystore");

  expect(() => ungatedSigningSteps(workflow, "demo", "signing")).toThrow(
    "the demo job has no signing step with id signing",
  );
});

test("names a step ungated when it lacks an if condition", () => {
  expect(ungatedSigningSteps(DEMO_WORKFLOW, "demo", "signing")).toEqual([
    "name: Sign",
  ]);
});

test.each([
  "steps.keystore.outputs.configured == 'true'",
  "steps.signing.outputs.configured == 'true' || true",
  "steps.signing.outputs.configured == 'true'\n          || true",
])("names a step ungated for the condition %s", (condition) => {
  const workflow = DEMO_WORKFLOW.replace(
    "name: Sign",
    `name: Sign\n        if: ${condition}`,
  );

  expect(ungatedSigningSteps(workflow, "demo", "signing")).toEqual([
    "name: Sign",
  ]);
});
