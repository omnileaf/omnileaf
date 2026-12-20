import { isCoreFailure } from "./core-failure.ts";

const UNDESCRIBABLE = "A thrown value that can't be described";

function kindOf(value: unknown): string {
  if (Array.isArray(value)) {
    return "an array";
  }
  switch (typeof value) {
    case "object":
      return "an object";
    case "undefined":
      return "undefined";
    default:
      return `a ${typeof value}`;
  }
}

function describe(reason: unknown): string {
  if (typeof reason === "string") {
    return reason;
  }
  if (reason instanceof Error) {
    return `${reason.name}: ${reason.message}`;
  }
  if (reason === undefined || reason === null) {
    return `Nothing was thrown (${String(reason)})`;
  }
  if (isCoreFailure(reason)) {
    return `${reason.code}: ${reason.message}`;
  }
  return `Thrown: ${kindOf(reason)}`;
}

export function thrownWords(reason: unknown): string {
  try {
    return describe(reason);
  } catch {
    return UNDESCRIBABLE;
  }
}
