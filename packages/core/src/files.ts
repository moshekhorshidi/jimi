import { constants } from 'node:fs';
import { lstat, open, opendir, realpath } from 'node:fs/promises';
import path from 'node:path';
import ignore from 'ignore';

export class ScanError extends Error {}

export function relativeName(name: string): boolean {
  return !!name && !/[\x00-\x1f\\:]/.test(name) && !path.isAbsolute(name) && !name.split('/').includes('..');
}

export class Project {
  private bytes = 0;
  private entries = 0;
  constructor(readonly root: string) {}

  async locate(name: string) {
    if (!relativeName(name)) throw new ScanError('Expected a relative path inside the project.');
    const target = path.resolve(this.root, name);
    try {
      const stat = await lstat(target);
      if (stat.isSymbolicLink() || await realpath(target) !== target) throw new ScanError('Symbolic links in configured paths are unsupported.');
      return stat;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }

  async read(name: string) {
    const stat = await this.locate(name);
    if (!stat) return undefined;
    if (!stat.isFile()) throw new ScanError('Expected a regular input file.');
    this.bytes += stat.size;
    if (stat.size > 2 ** 20 || this.bytes > 128 * 2 ** 20) throw new ScanError('Scan input exceeds the size limit.');
    const handle = await open(path.join(this.root, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino ||
          opened.size !== stat.size || await realpath(path.join(this.root, name)) !== path.join(this.root, name)) {
        throw new ScanError('An input changed during the scan. Retry with a stable checkout.');
      }
      // One extra byte detects growth without ever allocating beyond the checked size.
      const buffer = Buffer.alloc(stat.size + 1);
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      if (offset !== stat.size) throw new ScanError('An input changed size during the scan.');
      return buffer.toString('utf8', 0, offset);
    } finally {
      await handle.close();
    }
  }

  async discover(include: string[], exclude: string[]) {
    const sources: {file: string; scope: string}[] = [];
    const scopes = new Set(['.']);
    type IgnoreLayer = { directory: string; rules: ReturnType<typeof ignore> };
    const skip = new Set(['.git', 'node_modules', 'dist', 'coverage', '.next', 'build', '.venv', '__pycache__', 'vendor']);
    const walk = async (dir: string, parentScope: string, inherited: IgnoreLayer[]) => {
      if (dir !== '.' && await this.locate(path.posix.join(dir, '.git'))) return;
      const patterns = await this.read(path.posix.join(dir, '.gitignore'));
      const layers = patterns ? [...inherited, {directory: dir, rules: ignore().add(patterns)}] : inherited;
      let scope = parentScope;
      for (const marker of ['package.json', 'pyproject.toml', 'go.mod']) {
        if ((await this.locate(path.posix.join(dir, marker)))?.isFile()) {
          scope = dir;
          break;
        }
      }
      scopes.add(scope);
      const directory = await opendir(path.join(this.root, dir));
      for await (const item of directory) {
        if (++this.entries > 100000) throw new ScanError('Project exceeds the directory entry limit.');
        const file = path.posix.join(dir, item.name);
        if (skip.has(item.name) || item.isSymbolicLink() || !relativeName(file)) continue;
        const candidate = item.isDirectory() ? file + '/' : file;
        if (exclude.some(g => path.matchesGlob(candidate, g) || path.matchesGlob(file, g))) continue;
        let ignored = false;
        for (const layer of layers) {
          const relative = path.posix.relative(layer.directory, file) + (item.isDirectory() ? '/' : '');
          const match = layer.rules.test(relative);
          if (match.ignored || match.unignored) ignored = match.ignored;
        }
        if (ignored) continue;
        if (item.isDirectory()) await walk(file, scope, layers);
        else if (item.isFile() && /\.(?:[cm]?[jt]sx?|py|go)$/.test(file) && include.some(g => path.matchesGlob(file, g))) {
          sources.push({file, scope});
          if (sources.length > 10000) throw new ScanError('Project exceeds the source file limit.');
        }
      }
    };
    await walk('.', '.', []);
    return {sources: sources.sort((a,b) => a.file.localeCompare(b.file)), scopes: [...scopes].sort()};
  }
}
