const UNDESCRIBABLE = "A thrown value that can't be described";

function isCoreFailure(
  value: object,
): value is { readonly code: string; readonly message: string } {
  const fields = Object.keys(value).toSorted();
  return (
    fields.length === 2 &&
    fields[0] === "code" &&
    fields[1] === "message" &&
    typeof Reflect.get(value, "code") === "string" &&
    typeof Reflect.get(value, "message") === "string"
  );
}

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
  if (typeof reason === "object" && isCoreFailure(reason)) {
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
