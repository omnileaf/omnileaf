import { request } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { expect, test } from "vitest";

import {
  failUnlessServing,
  type Host,
  isPinnedContainer,
  pinnedDigestOf,
  withSteadyRaster,
} from "../visual/pinned-container.ts";

const DIGEST =
  "sha256:7852dc5a7d72f5fe458a597d690f6c42fbc8e9e26ddfa95f8e6ef552558d9bbf";
const IMAGE = `mcr.microsoft.com/playwright:v1.64.1-noble@${DIGEST}`;

const PINNED_HOST = {
  variables: {
    OMNILEAF_VISUAL_IMAGE_DIGEST: DIGEST,
    PLAYWRIGHT_BROWSERS_PATH: "/ms-playwright",
  },
  platform: "linux",
  arch: "x64",
} as const satisfies Host;

test("knows the pinned container by its digest, browsers and platform", () => {
  expect(isPinnedContainer(PINNED_HOST, IMAGE)).toBe(true);
});

test.each<[string, Host]>([
  [
    "another image's digest",
    {
      ...PINNED_HOST,
      variables: {
        ...PINNED_HOST.variables,
        OMNILEAF_VISUAL_IMAGE_DIGEST: DIGEST.replace("7852", "0000"),
      },
    },
  ],
  [
    "no digest",
    {
      ...PINNED_HOST,
      variables: { PLAYWRIGHT_BROWSERS_PATH: "/ms-playwright" },
    },
  ],
  [
    "browsers installed elsewhere",
    {
      ...PINNED_HOST,
      variables: { OMNILEAF_VISUAL_IMAGE_DIGEST: DIGEST },
    },
  ],
  ["macOS", { ...PINNED_HOST, platform: "darwin" }],
  ["an arm processor", { ...PINNED_HOST, arch: "arm64" }],
])("refuses a host with %s", (_, host) => {
  expect(isPinnedContainer(host, IMAGE)).toBe(false);
});

test("reads the digest the image is pinned by", () => {
  expect(pinnedDigestOf(`${IMAGE}\n`)).toBe(DIGEST);
});

test.each([
  ["a tag alone", "mcr.microsoft.com/playwright:v1.64.1-noble"],
  ["a short digest", IMAGE.slice(0, -1)],
  ["a digest of another kind", IMAGE.replace("sha256:", "sha512:")],
  ["a digest that is not hex", IMAGE.replace(/.$/u, "g")],
  ["text after the digest", `${IMAGE} latest`],
])("refuses an image pinned by %s", (_, image) => {
  expect(() => pinnedDigestOf(image)).toThrow("by its sha256 digest");
});

async function listening(
  host = "127.0.0.1",
): Promise<{ server: Server; url: string }> {
  const server = createServer((_, response) => response.end("ok"));
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the test server took no TCP port");
  }
  return { server, url: `http://localhost:${String(address.port)}` };
}

async function answering(url: string): Promise<void> {
  const context = await request.newContext();
  try {
    await failUnlessServing(context, url);
  } finally {
    await context.dispose();
  }
}

test("goes ahead while the web server answers", async () => {
  const { server, url } = await listening();
  try {
    await expect(answering(url)).resolves.toBeUndefined();
  } finally {
    server.close();
  }
});

test("reaches a web server that answers on IPv6 alone", async () => {
  const { server, url } = await listening("::1");
  try {
    await expect(answering(url)).resolves.toBeUndefined();
  } finally {
    server.close();
  }
});

test("names a stopped web server rather than a refused connection", async () => {
  const { server, url } = await listening();
  await new Promise((resolve) => server.close(resolve));

  await expect(answering(url)).rejects.toThrow(
    "The web server the visual checks draw from has stopped",
  );
});

test("draws chromium on one raster thread and keeps a project's own launch options", () => {
  const [chromium, webkit] = withSteadyRaster([
    {
      name: "android",
      use: {
        browserName: "chromium",
        launchOptions: { args: ["--lang=en"], slowMo: 5 },
      },
    },
    { name: "ios", use: { browserName: "webkit" } },
  ]);

  expect(chromium?.use.launchOptions).toEqual({
    args: ["--lang=en", "--disable-partial-raster", "--num-raster-threads=1"],
    slowMo: 5,
  });
  expect(webkit?.use).toEqual({ browserName: "webkit" });
});
