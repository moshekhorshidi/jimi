import ts from 'typescript';
import type { Location } from './env.js';
import { keyPattern } from './config.js';

export interface Reference { key: string; location: Location; hasFallback: boolean; language: string }
function envObject(n: ts.Node): boolean {
  if (ts.isParenthesizedExpression(n)) return envObject(n.expression);
  if (!ts.isPropertyAccessExpression(n) || n.name.text !== 'env') return false;
  const base = n.expression;
  return ts.isIdentifier(base) && base.text === 'process' ||
    ts.isMetaProperty(base) && base.keywordToken === ts.SyntaxKind.ImportKeyword && base.name.text === 'meta';
}

export function scanSource(text: string, file: string) {
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const references: Reference[] = [];
  const dynamic: Location[] = [];
  function record(node: ts.Node, key?: string, fallback = false) {
    const point = ast.getLineAndCharacterOfPosition(node.getStart(ast));
    const location = {file, line: point.line + 1, column: point.character + 1};
    if (key && keyPattern.test(key)) references.push({key, location, hasFallback: fallback, language: /[cm]?tsx?$/.test(file) ? 'typescript' : 'javascript'});
    else dynamic.push(location);
  }
  function visit(n: ts.Node) {
    if ((ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) && envObject(n.expression)) {
      let expr: ts.Node = n;
      while (ts.isParenthesizedExpression(expr.parent)) expr = expr.parent;
      const p = expr.parent;
      if (ts.isBinaryExpression(p) && p.left === expr && p.operatorToken.kind === ts.SyntaxKind.EqualsToken) return;
      const fallback = ts.isBinaryExpression(p) && p.left === expr &&
        [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(p.operatorToken.kind);
      const property = ts.isPropertyAccessExpression(n) ? n.name : n.argumentExpression;
      const known = ts.isPropertyAccessExpression(n) || ts.isStringLiteralLike(property);
      record(n, known ? (property as ts.Identifier).text : undefined, fallback);
    } else if (ts.isVariableDeclaration(n) && n.initializer && envObject(n.initializer) && ts.isObjectBindingPattern(n.name)) {
      for (const element of n.name.elements) {
        const name = element.propertyName ?? element.name;
        const known = !element.dotDotDotToken && (ts.isStringLiteralLike(name) || ts.isIdentifier(name));
        record(element, known ? name.text : undefined, !!element.initializer);
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(ast);
  return {references, dynamic};
}
