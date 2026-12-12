export interface Location { file: string; line: number; column: number }
export interface Entry { key: string; value: string; location: Location }

export function parseEnv(source: string, file: string) {
  const entries: Entry[] = [];
  const errors: Location[] = [];
  const lines = source.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(?:#|$)/.test(line)) continue;
    const match = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    const location = {file, line: i + 1, column: (match?.[1].length ?? 0) + 1};
    if (!match) { errors.push(location); continue; }
    const [, , key, raw] = match;
    const quote = raw[0];
    let value = '';
    if (quote === '"' || quote === "'" || quote === "`") {
      let chunk = raw.slice(1);
      let closed = false;
      while (true) {
        let pos = 0;
        while (pos < chunk.length) {
          const c = chunk[pos++];
          if (c === quote) { closed = true; break; }
          if (c === '\\' && quote === '"' && pos < chunk.length) {
            const next = chunk[pos++];
            value += ({n:'\n',r:'\r','"':'"','\\':'\\'} as Record<string,string>)[next] ?? ('\\' + next);
          } else value += c;
        }
        if (closed || i + 1 >= lines.length) {
          if (!closed || !/^\s*(?:#.*)?$/.test(chunk.slice(pos))) errors.push(location);
          break;
        }
        value += '\n';
        chunk = lines[++i];
      }
      if (errors.at(-1) === location) continue;
    } else value = raw.split('#', 1)[0].trim();
    entries.push({key, value, location});
  }
  return {entries, errors};
}
