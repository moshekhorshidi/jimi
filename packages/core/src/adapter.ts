import ts from 'typescript';
import type { Location } from './env.js';
import { keyPattern } from './config.js';

export interface Reference { key: string; location: Location; hasFallback: boolean; language: string }
const viteBuiltins = new Set(['MODE', 'BASE_URL', 'PROD', 'DEV', 'SSR']);

function transparent(n: ts.Node) {
  return ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n)
    || ts.isNonNullExpression(n) || ts.isTypeAssertionExpression(n);
}

function envObject(n: ts.Node): 'process' | 'import.meta' | undefined {
  if (transparent(n)) return envObject(n.expression);
  if (!ts.isPropertyAccessExpression(n) || n.name.text !== 'env') return;
  const base = n.expression;
  if (ts.isIdentifier(base) && base.text === 'process') return 'process';
  if (ts.isMetaProperty(base) && base.keywordToken === ts.SyntaxKind.ImportKeyword && base.name.text === 'meta') return 'import.meta';
}

export function scanSource(text: string, file: string) {
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const references: Reference[] = [];
  const dynamic: Location[] = [];
  function record(node: ts.Node, base: ts.Expression, key?: string, fallback = false) {
    // Framework constants do not consume project configuration.
    if (key && viteBuiltins.has(key) && envObject(base) === 'import.meta') return;
    const point = ast.getLineAndCharacterOfPosition(node.getStart(ast));
    const location = {file, line: point.line + 1, column: point.character + 1};
    if (key && keyPattern.test(key)) references.push({key, location, hasFallback: fallback, language: /[cm]?tsx?$/.test(file) ? 'typescript' : 'javascript'});
    else dynamic.push(location);
  }
  function visit(n: ts.Node) {
    if ((ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) && envObject(n.expression)) {
      let expr: ts.Node = n;
      while (transparent(expr.parent) && expr.parent.expression === expr) expr = expr.parent;
      const p = expr.parent;
      if (ts.isDeleteExpression(p) && p.expression === expr) {
        // The key expression can itself read another environment variable.
        if (ts.isElementAccessExpression(n)) visit(n.argumentExpression);
        return;
      }
      if (ts.isBinaryExpression(p) && p.left === expr && p.operatorToken.kind === ts.SyntaxKind.EqualsToken) return;
      const fallback = ts.isBinaryExpression(p) && p.left === expr &&
        [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(p.operatorToken.kind);
      const property = ts.isPropertyAccessExpression(n) ? n.name : n.argumentExpression;
      const known = ts.isPropertyAccessExpression(n) || ts.isStringLiteralLike(property);
      record(n, n.expression, known ? (property as ts.Identifier).text : undefined, fallback);
    } else if (ts.isVariableDeclaration(n) && n.initializer && envObject(n.initializer) && ts.isObjectBindingPattern(n.name)) {
      for (const element of n.name.elements) {
        const name = element.propertyName ?? element.name;
        const known = !element.dotDotDotToken && (ts.isStringLiteralLike(name) || ts.isIdentifier(name));
        record(element, n.initializer, known ? name.text : undefined, !!element.initializer);
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(ast);
  return {references, dynamic};
}
