import { lstat, opendir, readFile, realpath } from 'node:fs/promises';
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
      if (await realpath(target) !== target) throw new ScanError('Symbolic links in configured paths are unsupported.');
      return await lstat(target);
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
    return readFile(path.join(this.root, name), 'utf8');
  }

  async discover(include: string[], exclude: string[]) {
    const sources: {file: string; scope: string}[] = [];
    const scopes = new Set(['.']);
    const ignored = ignore().add(await this.read('.gitignore') ?? '');
    const skip = new Set(['.git', 'node_modules', 'dist', 'coverage', '.next', 'build']);
    const walk = async (dir: string, parentScope: string) => {
      const scope = (await this.locate(path.posix.join(dir, 'package.json')))?.isFile() ? dir : parentScope;
      scopes.add(scope);
      const directory = await opendir(path.join(this.root, dir));
      for await (const item of directory) {
        if (++this.entries > 100000) throw new ScanError('Project exceeds the directory entry limit.');
        const file = path.posix.join(dir, item.name);
        if (skip.has(item.name) || item.isSymbolicLink() || !relativeName(file)) continue;
        const candidate = item.isDirectory() ? file + '/' : file;
        if (ignored.ignores(candidate) || exclude.some(g => path.matchesGlob(candidate, g) || path.matchesGlob(file, g))) continue;
        if (item.isDirectory()) await walk(file, scope);
        else if (item.isFile() && /\.[cm]?[jt]sx?$/.test(file) && include.some(g => path.matchesGlob(file, g))) {
          sources.push({file, scope});
          if (sources.length > 10000) throw new ScanError('Project exceeds the source file limit.');
        }
      }
    };
    await walk('.', '.');
    return {sources: sources.sort((a,b) => a.file.localeCompare(b.file)), scopes: [...scopes].sort()};
  }
}
