import type {
  APIRequestContext,
  LaunchOptions,
  PageAssertionsToHaveScreenshotOptions,
} from "@playwright/test";
import { readFileSync } from "node:fs";

import { TEST_BROWSER_CONTEXT } from "../browser-context.ts";

const DIGEST_VARIABLE = "OMNILEAF_VISUAL_IMAGE_DIGEST";
const IMAGE_BROWSERS = "/ms-playwright";
const IMAGE_PLATFORM = "linux";
const IMAGE_ARCHITECTURE = "x64";

export const PINNED_SURFACE_BASE = {
  testDir: "tests/visual",
  snapshotPathTemplate:
    "{testDir}/baselines/{testFileDir}/{projectName}/{arg}{ext}",
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: "list",
  use: {
    ...TEST_BROWSER_CONTEXT,
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
} as const;

const STEADY_CHROMIUM_RASTER = [
  "--disable-partial-raster",
  "--num-raster-threads=1",
];

/** Chromium redraws only the tiles that changed, on several threads, so under load the antialiased edges of a still page can come out a level apart between two runs. */
export function withSteadyRaster<
  P extends {
    readonly use: {
      readonly browserName: string;
      readonly launchOptions?: LaunchOptions;
    };
  },
>(projects: readonly P[]): P[] {
  return projects.map((project) =>
    project.use.browserName === "chromium"
      ? {
          ...project,
          use: {
            ...project.use,
            launchOptions: {
              ...project.use.launchOptions,
              args: [
                ...(project.use.launchOptions?.args ?? []),
                ...STEADY_CHROMIUM_RASTER,
              ],
            },
          },
        }
      : project,
  );
}

export const STEADY_SCREENSHOT = {
  animations: "disabled",
  caret: "hide",
  maxDiffPixels: 0,
  threshold: 0,
} as const satisfies PageAssertionsToHaveScreenshotOptions;

const SHA256_DIGEST = /@(?<digest>sha256:[0-9a-f]{64})$/u;

export function pinnedDigestOf(image: string): string {
  const reference = image.trim();
  const digest = SHA256_DIGEST.exec(reference)?.groups?.digest;
  if (digest === undefined) {
    throw new Error(
      `Pin the visual checks' image by its sha256 digest, not as ${reference}.`,
    );
  }
  return digest;
}

export interface Host {
  readonly variables: Readonly<Record<string, string | undefined>>;
  readonly platform: string;
  readonly arch: string;
}

export function isPinnedContainer(host: Host, image: string): boolean {
  return (
    host.variables[DIGEST_VARIABLE] === pinnedDigestOf(image) &&
    host.variables.PLAYWRIGHT_BROWSERS_PATH === IMAGE_BROWSERS &&
    host.platform === IMAGE_PLATFORM &&
    host.arch === IMAGE_ARCHITECTURE
  );
}

export function refuseOutsidePinnedContainer(): void {
  const image = readFileSync(
    new URL("container-image.txt", import.meta.url),
    "utf8",
  );
  const host = {
    variables: process.env,
    platform: process.platform,
    arch: process.arch,
  };
  if (!isPinnedContainer(host, image)) {
    console.error(
      "The visual checks run only in the pinned Playwright container, so every baseline is drawn with the same fonts: run them with cargo xtask visual.",
    );
    process.exit(1);
  }
}

const SERVER_ANSWER_MS = 5000;

export async function failUnlessServing(
  request: APIRequestContext,
  baseURL: string | undefined,
): Promise<void> {
  if (baseURL === undefined) {
    throw new Error("The visual checks need a baseURL to draw from.");
  }
  try {
    await request.head(baseURL, { timeout: SERVER_ANSWER_MS });
  } catch (error) {
    throw new Error(
      `The web server the visual checks draw from has stopped answering at ${baseURL}, most often because the container ran out of memory: give it more with --memory or fewer CPUs with --cpus.`,
      { cause: error },
    );
  }
}
