const UNWRITABLE_OBJECT = "An object that can't be written out";

function textField(
  value: object,
  field: "code" | "message",
): string | undefined {
  const found: unknown = Reflect.get(value, field);
  return typeof found === "string" && found !== "" ? found : undefined;
}

function failureWords(value: object): string | undefined {
  const code = textField(value, "code");
  const message = textField(value, "message");
  if (code !== undefined && message !== undefined) {
    return `${code}: ${message}`;
  }
  return message ?? code;
}

/** `JSON.stringify` answers undefined for a value whose `toJSON` gives undefined, though its type says a string. */
const jsonOf = (value: object): string | undefined => JSON.stringify(value);

function writtenOut(value: object): string {
  try {
    return jsonOf(value) ?? UNWRITABLE_OBJECT;
  } catch {
    return UNWRITABLE_OBJECT;
  }
}

function objectWords(value: object | null): string {
  if (value === null) {
    return "Nothing was thrown (null)";
  }
  if (value instanceof Error) {
    return `${value.name}: ${value.message}`;
  }
  return failureWords(value) ?? writtenOut(value);
}

export function thrownWords(reason: unknown): string {
  switch (typeof reason) {
    case "string":
      return reason;
    case "number":
    case "boolean":
    case "bigint":
      return String(reason);
    case "symbol":
      return reason.toString();
    case "function":
      return `A function named ${reason.name === "" ? "nothing" : reason.name}`;
    case "undefined":
      return "Nothing was thrown (undefined)";
    case "object":
      return objectWords(reason);
  }
}
