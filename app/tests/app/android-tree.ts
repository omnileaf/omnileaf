export interface TreeNode {
  readonly role: string;
  readonly name: string;
  readonly hint: string;
  readonly id: string;
  readonly isCheckable: boolean;
  readonly isChecked: boolean;
  readonly isClickable: boolean;
  readonly isFocusable: boolean;
}

const NODE = /<[\w.$]+((?:\s+[\w-]+="[^"]*")+)\s*\/?>/g;
const ATTRIBUTE = /([\w-]+)="([^"]*)"/g;
const ENTITY = /&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi;
const NAMED_ENTITIES = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
]);
const DECIMAL = 10;
const HEXADECIMAL = 16;
const TRUE = "true";
const SLIDER = "SeekBar";

function decoded(value: string): string {
  return value.replace(
    ENTITY,
    (entity, decimal?: string, hex?: string, name?: string) => {
      if (decimal !== undefined) {
        return String.fromCodePoint(Number.parseInt(decimal, DECIMAL));
      }
      return hex === undefined
        ? (NAMED_ENTITIES.get(name ?? "") ?? entity)
        : String.fromCodePoint(Number.parseInt(hex, HEXADECIMAL));
    },
  );
}

function nodeFrom(attributes: ReadonlyMap<string, string>): TreeNode {
  const text = attributes.get("text") ?? "";
  const description = attributes.get("content-desc") ?? "";
  return {
    role: (attributes.get("class") ?? "").split(".").at(-1) ?? "",
    name: description === "" ? text : description,
    hint: attributes.get("hint") ?? "",
    id: attributes.get("resource-id") ?? "",
    isCheckable: attributes.get("checkable") === TRUE,
    isChecked: attributes.get("checked") === TRUE,
    isClickable: attributes.get("clickable") === TRUE,
    isFocusable: attributes.get("focusable") === TRUE,
  };
}

/** Android's own tree, as a screen reader is given it, read from the driver's dump of the native screen. */
export function treeNodes(source: string): readonly TreeNode[] {
  return [...source.matchAll(NODE)].map(([, attributes = ""]) =>
    nodeFrom(
      new Map(
        [...attributes.matchAll(ATTRIBUTE)].map(([, name = "", value = ""]) => [
          name,
          decoded(value),
        ]),
      ),
    ),
  );
}

/** Chromium puts a text field's label in its hint, so a field with one is named. */
export function namelessControls(
  nodes: readonly TreeNode[],
): readonly TreeNode[] {
  return nodes.filter(
    ({ role, name, hint, isCheckable, isClickable, isFocusable }) =>
      (isCheckable || role === SLIDER || (isClickable && isFocusable)) &&
      name.trim() === "" &&
      hint.trim() === "",
  );
}
