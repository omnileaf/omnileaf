import type { Plugin } from "vite";

const CLIENT_ENVIRONMENT = "client";

export const ON_THE_CLIENT_BUILD = {
  apply: "build",
  applyToEnvironment: (environment: { readonly name: string }) =>
    environment.name === CLIENT_ENVIRONMENT,
} as const satisfies Pick<Plugin, "apply" | "applyToEnvironment">;
