export function isCoreFailure(
  value: unknown,
): value is { readonly code: string; readonly message: string } {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const fields = Object.keys(value).toSorted();
  return (
    fields.length === 2 &&
    fields[0] === "code" &&
    fields[1] === "message" &&
    typeof Reflect.get(value, "code") === "string" &&
    typeof Reflect.get(value, "message") === "string"
  );
}
