import { posix } from "node:path";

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
const COMMANDS_THAT_CHANGE_A_PHONE = [
  /\brun-as\b/,
  /\bpm clear\b/,
  /\bpm uninstall\b/,
  /uninstall/i,
  /\blocksettings\b/,
  /\brm\b/,
  /\bcp\b/,
  /\btouch\b/,
  /\bmkdir\b/,
  /\bmv\b/,
  /\bpush\b/,
  /\binstall -r\b/,
  /\bsm (?:partition|set-virtual-disk|unmount|mount|forget)\b/,
];
const APPIUM_CALLS_THAT_CHANGE_A_PHONE = [
  /\bremoveApp\b/,
  /\binstallApp\b/,
  /\bclearApp\b/,
  /\bfullReset\b/,
];

interface LocalImport {
  readonly path: string;
  readonly specifier: string;
  readonly typeOnly: boolean;
}

function parsed(source: string): ts.SourceFile {
  return ts.createSourceFile("spec.ts", source, ts.ScriptTarget.Latest, true);
}

function isLocal(specifier: string): boolean {
  return specifier.startsWith("./") || specifier.startsWith("../");
}

function isModuleSpecifier(node: ts.Node): boolean {
  const { parent } = node;
  return (
    (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) &&
    parent.moduleSpecifier === node
  );
}

function visit(node: ts.Node, found: (node: ts.Node) => void): void {
  found(node);
  ts.forEachChild(node, (child) => {
    visit(child, found);
  });
}

function localImports(file: string, source: ts.SourceFile): LocalImport[] {
  const imports: LocalImport[] = [];
  const add = (specifier: string, typeOnly: boolean): void => {
    if (isLocal(specifier)) {
      imports.push({
        path: posix.join(posix.dirname(file), specifier),
        specifier,
        typeOnly,
      });
    }
  };
  visit(source, (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const typeOnly = ts.isImportDeclaration(node)
        ? node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword
        : node.isTypeOnly;
      add(node.moduleSpecifier.text, typeOnly);
    }
    const [argument] = ts.isCallExpression(node) ? node.arguments : [];
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      argument !== undefined &&
      ts.isStringLiteralLike(argument)
    ) {
      add(argument.text, false);
    }
  });
  return imports;
}

function commandText(source: ts.SourceFile): string {
  const literals: string[] = [];
  visit(source, (node) => {
    if (
      (ts.isStringLiteralLike(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)) &&
      !isModuleSpecifier(node)
    ) {
      literals.push(node.text);
    }
  });
  return literals.join(" ");
}

function identifierText(source: ts.SourceFile): string {
  const names: string[] = [];
  visit(source, (node) => {
    if (ts.isIdentifier(node)) {
      names.push(node.text);
    }
  });
  return names.join(" ");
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

interface FileFacts {
  readonly imports: readonly LocalImport[];
  readonly changesAPhone: boolean;
}

function factsOf(path: string, source: string): FileFacts {
  const tree = parsed(source);
  const commands = commandText(tree);
  const identifiers = identifierText(tree);
  return {
    imports: localImports(path, tree),
    changesAPhone:
      COMMANDS_THAT_CHANGE_A_PHONE.some((pattern) => pattern.test(commands)) ||
      APPIUM_CALLS_THAT_CHANGE_A_PHONE.some(
        (pattern) => pattern.test(identifiers) || pattern.test(commands),
      ),
  };
}

function reachableFacts(
  file: string,
  files: ReadonlyMap<string, string>,
  known: Map<string, FileFacts>,
): FileFacts[] {
  const visited = new Set<string>();
  const reached: FileFacts[] = [];
  const pending: LocalImport[] = [
    { path: file, specifier: file, typeOnly: false },
  ];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const source = files.get(next.path);
    if (visited.has(next.path) || (source === undefined && next.typeOnly)) {
      continue;
    }
    visited.add(next.path);
    if (source === undefined) {
      throw new Error(
        `${file} reaches ${next.specifier}, which is not among the files the guard read`,
      );
    }
    const facts = known.get(next.path) ?? factsOf(next.path, source);
    known.set(next.path, facts);
    reached.push(facts);
    pending.push(...facts.imports);
  }
  return reached;
}

export function specsConsidered(
  files: ReadonlyMap<string, string>,
): readonly string[] {
  const known = new Map<string, FileFacts>();
  return [...files.keys()]
    .filter(
      (file) => SPEC_FILE.test(file) && !SPEC_FOR_OTHER_PLATFORMS.test(file),
    )
    .filter((file) =>
      reachableFacts(file, files, known).some((facts) => facts.changesAPhone),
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
