import type { SyntaxNode } from '@lezer/common';
import { parser as python } from '@lezer/python';
import { parser as go } from '@lezer/go';
import type { Reference } from './adapter.js';
import { keyPattern } from './config.js';
import type { Location } from './env.js';

function children(node: SyntaxNode): SyntaxNode[] {
  const result: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) result.push(child);
  return result;
}

// Keep expressions, concatenation, interpolation and escaped keys conservative.
function literal(raw: string): string | undefined {
  const match = /^(?:r|u)?("""|'''|"|'|`)([A-Za-z_][A-Za-z_0-9]*)\1$/i.exec(raw);
  return match?.[2];
}

export function scanPythonGo(source: string, file: string) {
  const isPython = file.endsWith('.py');
  const tree = (isPython ? python : go).parse(source);
  const references: Reference[] = [];
  const dynamic: Location[] = [];
  const modules = new Set<string>();
  const imports = new Map<string, string>();
  const read = (node: SyntaxNode) => source.slice(node.from, node.to);
  tree.iterate({enter(cursor) {
    if (cursor.name === 'ImportSpec' && !isPython) {
      const parts = children(cursor.node);
      if (/^(?:"os"|`os`)$/.test(read(parts[parts.length - 1]))) {
        modules.add(parts.length === 1 ? 'os' : read(parts[0]));
      }
    }
    if (cursor.name === 'ImportStatement' && isPython) {
      const parts = children(cursor.node).map(read);
      const fromOS = parts[0] === 'from' && parts[1] === 'os' && parts[2] === 'import';
      if (!fromOS && parts[0] !== 'import') return;
      const entries = parts.slice(fromOS ? 3 : 1).filter(p => p !== '(' && p !== ')').join(' ').split(',');
      for (const entry of entries) {
        const match = /^(os|getenv|environ)(?: as (\w+))?$/.exec(entry.trim());
        if (!match) continue;
        const name = match[2] ?? match[1];
        if (fromOS) imports.set(name, match[1]);
        else if (match[1] === 'os') modules.add(name);
      }
    }
  }});
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') lineStarts.push(i + 1);
  let line = 0;
  function record(offset: number, key: string | undefined, optional: boolean) {
    while (line + 1 < lineStarts.length && lineStarts[line + 1] <= offset) line++;
    const location = {file, line: line + 1, column: offset - lineStarts[line] + 1};
    if (key && keyPattern.test(key)) {
      references.push({key, location, hasFallback: optional, language: isPython ? 'python' : 'go'});
    } else dynamic.push(location);
  }
  function member(node: SyntaxNode, depth = 0): string {
    // Inspect syntax nodes individually so strings and comments cannot become access paths.
    if (node.name === 'VariableName') {
      const name = read(node);
      return modules.has(name) ? 'os' : imports.get(name) ?? '';
    }
    if (depth >= 2 || (node.name !== 'MemberExpression' && node.name !== 'SelectorExpr')) return '';
    const [base, dot, field] = children(node);
    if (dot?.name !== '.' || !field) return '';
    return member(base, depth + 1) + '.' + read(field);
  }
  tree.iterate({enter(cursor) {
    if (cursor.name === 'MemberExpression' && isPython) {
      const node = cursor.node;
      const subscript = node.getChild('Subscript');
      if (!subscript || !node.firstChild || !['os.environ','environ'].includes(member(node.firstChild))) return;
      if (node.nextSibling?.name === 'AssignOp' || node.parent?.name === 'DeleteStatement') return;
      const parts = children(subscript);
      record(node.from, parts.length === 3 ? literal(read(parts[1])) : undefined, false);
    }
    if (cursor.name !== (isPython ? 'CallExpression' : 'CallExpr')) return;
    const node = cursor.node;
    if (!node.firstChild) return;
    const name = member(node.firstChild);
    const methods = isPython ? ['os.getenv','getenv','os.environ.get','environ.get'] : ['os.Getenv','os.LookupEnv'];
    if (!methods.includes(name)) return;
    const args = node.getChild(isPython ? 'ArgList' : 'Arguments');
    if (!args) return;
    const parts = children(args).filter(n => n.name !== 'Comment');
    let first = 1;
    if (isPython && parts[2]?.name === 'AssignOp') {
      const keyword = parts.findIndex((part, i) => part.name === 'VariableName'
        && read(part) === 'key' && parts[i + 1]?.name === 'AssignOp');
      first = keyword < 0 ? parts.length : keyword + 2;
    }
    const arg = parts[first];
    const delimiter = parts[first + 1]?.name;
    record(node.from, arg && (delimiter === ',' || delimiter === ')') ? literal(read(arg)) : undefined, true);
  }});
  return {references, dynamic};
}
