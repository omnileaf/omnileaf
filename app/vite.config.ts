import { paraglideVitePlugin } from "@inlang/paraglide-js";
import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { playwright } from "@vitest/browser-playwright";
import { execFileSync } from "node:child_process";
import { configDefaults, defineConfig } from "vitest/config";

import {
  javascriptLicences,
  type LicencesMode,
} from "./scripts/javascript-licences.ts";
import { buildDateOf } from "./scripts/build-date.ts";
import { BUILD_TARGET } from "./scripts/browser-floor.ts";
import { compileReaderEarly } from "./scripts/compile-reader-early.ts";
import { ecmascriptFloor } from "./scripts/ecmascript-floor.ts";
import { LUCIDE_ALIAS } from "./scripts/lucide-alias.ts";
import { thriftyPhoneForm } from "./scripts/phone-form-rules.ts";
import { sampleLibraryArt } from "./scripts/sample-library-art.ts";
import { TEST_BROWSER_CONTEXT } from "./tests/browser-context.ts";

const DEV_SERVER_PORT = 1420;
const APP_TEST_TIMEOUT_MS = 30_000;
const MOBILE_SESSION_TIMEOUT_MS = 330_000;
const APP_SPECS = "tests/app/**/*.e2e.ts";
const DESKTOP_ONLY_APP_SPECS = "tests/app/**/*.desktop.e2e.ts";
const ANDROID_ONLY_APP_SPECS = "tests/app/**/*.android.e2e.ts";
const IOS_ONLY_APP_SPECS = "tests/app/**/*.ios.e2e.ts";
const SLOW_APP_SPECS = "tests/app/**/*.slow.e2e.ts";
const SLOW_ANDROID_APP_SPECS = "tests/app/**/*.android.slow.e2e.ts";
const HARNESS_TESTS = "tests/app/**/*.test.ts";
const NODE_SCRIPT_TESTS = "scripts/**/*.node.test.ts";
const BRANDING = "../branding";
const NAME_MATCHES =
  "../crates/omnileaf-sync-proto/tests/golden/norm_matches.json";
/** The interface ships inside the app, so no newer version can appear while it runs. */
const NO_VERSION_POLLING = 0;

const phoneDevHost = process.env.TAURI_DEV_HOST;

function lastCommitDate(): string | undefined {
  try {
    return execFileSync("git", ["log", "-1", "--format=%cI"], {
      encoding: "utf8",
    }).trim();
  } catch {
    return undefined;
  }
}

const buildDate = buildDateOf({
  sourceDateEpoch: process.env.SOURCE_DATE_EPOCH,
  commitDate: lastCommitDate,
});
if (process.env.VITE_BUILD_DATE === undefined && buildDate !== undefined) {
  process.env.VITE_BUILD_DATE = buildDate;
}
const licencesMode: LicencesMode =
  process.env.UPDATE_LICENCES === undefined ? "verify" : "write";
const phoneAccess =
  phoneDevHost === undefined
    ? {}
    : { host: true, hmr: { host: phoneDevHost, clientPort: DEV_SERVER_PORT } };

const ICON_ARTWORK = "/src/lib/icons/";

function keepIconArtworkOutOfTheCss(filePath: string): false | undefined {
  return filePath.includes(ICON_ARTWORK) ? false : undefined;
}

export default defineConfig({
  build: {
    target: BUILD_TARGET,
    assetsInlineLimit: keepIconArtworkOutOfTheCss,
  },
  clearScreen: false,
  resolve: { alias: [LUCIDE_ALIAS] },
  server: {
    port: DEV_SERVER_PORT,
    strictPort: true,
    ...phoneAccess,
    watch: { ignored: ["**/src-tauri/**"] },
    fs: { allow: [BRANDING, NAME_MATCHES] },
  },
  plugins: [
    tailwindcss(),
    sveltekit({
      adapter: adapter({ fallback: "index.html" }),
      version: { pollInterval: NO_VERSION_POLLING },
    }),
    paraglideVitePlugin({
      project: "./project.inlang",
      outdir: "./src/lib/paraglide",
      outputStructure: "locale-modules",
      strategy: ["custom-chosen", "preferredLanguage", "baseLocale"],
    }),
    javascriptLicences(licencesMode),
    ecmascriptFloor(),
    compileReaderEarly(),
    thriftyPhoneForm(),
    sampleLibraryArt(),
  ],
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "components",
          include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
          exclude: [...configDefaults.exclude, NODE_SCRIPT_TESTS],
          expect: { requireAssertions: true },
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({ contextOptions: TEST_BROWSER_CONTEXT }),
            instances: [{ browser: "chromium" }],
          },
        },
      },
      {
        test: {
          name: "scripts",
          include: [NODE_SCRIPT_TESTS],
          environment: "node",
          expect: { requireAssertions: true },
        },
      },
      {
        test: {
          name: "harness",
          include: [HARNESS_TESTS],
          environment: "node",
          expect: { requireAssertions: true },
        },
      },
      {
        test: {
          name: "app",
          include: [APP_SPECS],
          exclude: [
            ...configDefaults.exclude,
            ANDROID_ONLY_APP_SPECS,
            IOS_ONLY_APP_SPECS,
            SLOW_APP_SPECS,
          ],
          environment: "node",
          fileParallelism: false,
          globalSetup: ["tests/app/desktop.ts"],
          expect: { requireAssertions: true },
          testTimeout: APP_TEST_TIMEOUT_MS,
          hookTimeout: APP_TEST_TIMEOUT_MS,
        },
      },
      {
        test: {
          name: "android",
          include: [APP_SPECS],
          exclude: [
            ...configDefaults.exclude,
            DESKTOP_ONLY_APP_SPECS,
            IOS_ONLY_APP_SPECS,
            SLOW_APP_SPECS,
          ],
          environment: "node",
          fileParallelism: false,
          globalSetup: ["tests/app/android.ts"],
          expect: { requireAssertions: true },
          testTimeout: APP_TEST_TIMEOUT_MS,
          hookTimeout: MOBILE_SESSION_TIMEOUT_MS,
        },
      },
      {
        test: {
          name: "android-slow",
          include: [SLOW_ANDROID_APP_SPECS],
          environment: "node",
          fileParallelism: false,
          globalSetup: ["tests/app/android.ts"],
          expect: { requireAssertions: true },
          testTimeout: APP_TEST_TIMEOUT_MS,
          hookTimeout: MOBILE_SESSION_TIMEOUT_MS,
        },
      },
      {
        test: {
          name: "ios",
          include: [APP_SPECS],
          exclude: [
            ...configDefaults.exclude,
            DESKTOP_ONLY_APP_SPECS,
            ANDROID_ONLY_APP_SPECS,
            SLOW_APP_SPECS,
          ],
          environment: "node",
          fileParallelism: false,
          globalSetup: ["tests/app/ios.ts"],
          setupFiles: ["tests/app/ios-start-logs.setup.ts"],
          expect: { requireAssertions: true },
          testTimeout: APP_TEST_TIMEOUT_MS,
          hookTimeout: MOBILE_SESSION_TIMEOUT_MS,
        },
      },
    ],
  },
});
