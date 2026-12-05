import ts from "typescript";

export interface Violation {
  readonly file: string;
  readonly reasons: readonly string[];
}

const EMULATOR_ONLY_HELPER = "describeOnEmulator";
const SPEC_FILE = /\.e2e\.ts$/;
const SPEC_FOR_OTHER_PLATFORMS = /\.(desktop|ios)\.e2e\.ts$/;
const REGISTERS_OUTSIDE_THE_HELPER = new Set([
  "beforeAll",
  "afterAll",
  "beforeEach",
  "afterEach",
  "test",
  "it",
  "describe",
  "useAppSession",
]);
const CHANGES_WHAT_A_PHONE_HOLDS = [
  /\brun-as\b/,
  /\bpm clear\b/,
  /\bpm uninstall\b/,
  /uninstall/i,
  /\bremoveApp\b/,
  /\binstallApp\b/,
  /\bclearApp\b/,
  /\bfullReset\b/,
  /\blocksettings\b/,
  /\brm -\w*/,
  /\bmkdir\b/,
  /\bmv\b/,
  /\bpush\b/,
  /\binstall -r\b/,
];

function normalized(source: string): string {
  return source.replace(/["'`,[\](){}]/g, " ").replace(/\s+/g, " ");
}

function parsed(source: string): ts.SourceFile {
  return ts.createSourceFile("spec.ts", source, ts.ScriptTarget.Latest, true);
}

function localImports(source: string): string[] {
  return parsed(source)
    .statements.filter(ts.isImportDeclaration)
    .map((statement) => statement.moduleSpecifier)
    .filter(ts.isStringLiteral)
    .map(({ text }) => text)
    .filter((specifier) => specifier.startsWith("./"))
    .map((specifier) => specifier.slice("./".length));
}

function rootName(expression: ts.Expression): string | undefined {
  if (ts.isIdentifier(expression)) {
    return expression.text;
  }
  if (
    ts.isCallExpression(expression) ||
    ts.isPropertyAccessExpression(expression) ||
    ts.isElementAccessExpression(expression)
  ) {
    return rootName(expression.expression);
  }
  return undefined;
}

function calledAtTopLevel(statement: ts.Statement): string[] {
  if (ts.isExpressionStatement(statement)) {
    return [rootName(statement.expression)].filter(
      (name) => name !== undefined,
    );
  }
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations
      .map(({ initializer }) => initializer && rootName(initializer))
      .filter((name) => name !== undefined);
  }
  return [];
}

function guardFaults(source: string): string[] {
  const called = parsed(source).statements.flatMap(calledAtTopLevel);
  const outside = called.filter((name) =>
    REGISTERS_OUTSIDE_THE_HELPER.has(name),
  );
  const faults = outside.map(
    (name) => `${name} sits outside ${EMULATOR_ONLY_HELPER}`,
  );
  return called.includes(EMULATOR_ONLY_HELPER)
    ? faults
    : [...faults, `${EMULATOR_ONLY_HELPER} is never called`];
}

function reachableText(
  file: string,
  files: ReadonlyMap<string, string>,
): string {
  const visited = new Set<string>();
  const pending = [file];
  const texts: string[] = [];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (visited.has(next)) {
      continue;
    }
    visited.add(next);
    const source = files.get(next) ?? "";
    texts.push(source);
    pending.push(...localImports(source));
  }
  return normalized(texts.join("\n"));
}

export function specsConsidered(
  files: ReadonlyMap<string, string>,
): readonly string[] {
  return [...files.keys()]
    .filter(
      (file) => SPEC_FILE.test(file) && !SPEC_FOR_OTHER_PLATFORMS.test(file),
    )
    .filter((file) =>
      CHANGES_WHAT_A_PHONE_HOLDS.some((pattern) =>
        pattern.test(reachableText(file, files)),
      ),
    );
}

export function unguardedSpecs(
  files: ReadonlyMap<string, string>,
): readonly Violation[] {
  const considered = new Set(specsConsidered(files));
  return [...files.entries()]
    .filter(([file]) => considered.has(file))
    .map(([file, source]) => ({ file, reasons: guardFaults(source) }))
    .filter(({ reasons }) => reasons.length > 0);
}
