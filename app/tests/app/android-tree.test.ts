import { expect, test } from "vitest";

import { namelessControls, treeNodes } from "./android-tree.ts";

function node(role: string, attributes: Record<string, string>): string {
  const shown = Object.entries({
    class: `android.widget.${role}`,
    ...attributes,
  })
    .map(([name, value]) => `${name}="${value}"`)
    .join(" ");
  return `<android.widget.${role} ${shown} />`;
}

test("reads a control's name, role and state from the dump", () => {
  const [bold] = treeNodes(
    node("Switch", {
      text: "",
      "content-desc": "Bold &amp; &quot;large&quot; &#8217;",
      "resource-id": "bits-c1",
      checkable: "true",
      checked: "true",
    }),
  );

  expect(bold).toMatchObject({
    role: "Switch",
    name: 'Bold & "large" ’',
    id: "bits-c1",
    isCheckable: true,
    isChecked: true,
  });
});

test("finds a control whose only identity is its generated id", () => {
  const source = [
    node("Button", { text: "Sort", clickable: "true", focusable: "true" }),
    node("EditText", { hint: "Search", clickable: "true", focusable: "true" }),
    node("View", { clickable: "true", focusable: "false" }),
    node("SeekBar", { "resource-id": "bits-c2" }),
    node("Switch", { "resource-id": "bits-c3", checkable: "true" }),
  ].join("");

  expect(namelessControls(treeNodes(source)).map(({ id }) => id)).toEqual([
    "bits-c2",
    "bits-c3",
  ]);
});
