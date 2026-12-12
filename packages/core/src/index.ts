import path from 'node:path';
import { realpath } from 'node:fs/promises';
import { Project, ScanError } from './files.js';
import { parseJson, configSchema, contractSchema } from './config.js';
import { scanPythonGo } from './python-go.js';
import { scanSource, type Reference } from './adapter.js';
import { parseEnv, type Entry, type Location } from './env.js';
import { rules, validate, type Rule } from './rules.js';
export { rules, ScanError };

interface Variable {
  key: string; scope: string; required: boolean; external: boolean; documented: boolean;
  type?: string; references: Reference[]; definitions: {location: Location; isEmpty: boolean}[];
}
interface Diagnostic {
  scope: string; ruleId: Rule; severity: 'error'|'warning'|'info'; confidence: 'high'|'medium'|'low';
  key?: string; message: string; suggestion: string; locations: Location[];
}
export interface ScanOptions { path?: string; profile?: string; contractOnly?: boolean; requireSources?: boolean }

interface ConfigurationInput {
  path: string;
  role: 'config' | 'contract' | 'template' | 'profile';
}

const profileAliases = new Map([
  ['dev', 'development'],
  ['development', 'dev'],
  ['prod', 'production'],
  ['production', 'prod'],
  ['testing', 'test'],
  ['test', 'testing']
]);

export async function analyzeProject(options: ScanOptions = {}) {
  const start = performance.now();
  const base = new Project(await realpath(options.path ?? '.'));
  const configPath = 'envdoctor.config.json';
  const configText = await base.read(configPath);
  const config = parseJson(configSchema, configText ?? '{"version":1}', configPath);
  const configuration: ConfigurationInput[] = [];
  if (configText !== undefined) configuration.push({path: configPath, role: 'config'});
  const relativeToSelection = (file: string) => path.posix.join(config.root, file);
  if (!(await base.locate(config.root))?.isDirectory()) throw new ScanError('Configured root must be a project directory.');
  const project = new Project(path.resolve(base.root, config.root));
  const requestedProfile = options.profile ?? config.defaultProfile;
  const profile = Object.hasOwn(config.profiles, requestedProfile)
    ? requestedProfile
    : profileAliases.get(requestedProfile) ?? requestedProfile;
  if (!Object.hasOwn(config.profiles, profile)) throw new ScanError('Unknown profile. Check the profiles in envdoctor.config.json.');
  const files = config.profiles[profile].map(f => path.posix.normalize(f));
  if (files.includes(path.posix.normalize(config.exampleFile))) throw new ScanError('The documentation file cannot be a profile input.');
  const {sources, scopes} = await project.discover(config.include, config.exclude);
  if (options.requireSources && !sources.length) {
    throw new ScanError('No supported source files matched. Check the project path and include or ignore rules.');
  }
  const groups = Map.groupBy(sources, s => s.scope);
  const diagnostics: Diagnostic[] = [];
  const variables: Variable[] = [];
  let envFiles = 0;
  for (const scope of scopes) {
    const reportScope = relativeToSelection(scope);
    const index = new Map<string, Variable>();
    const values = new Map<string, Entry>();
    const dynamic: Location[] = [];
    const scoped = (f: string) => path.posix.join(scope, f);
    const lookup = (key: string) => {
      let variable = index.get(key);
      if (!variable) {
        variable = {key, scope:reportScope, required:false, external:false, documented:false, references:[], definitions:[]};
        index.set(key, variable);
      }
      return variable;
    };
    function issue(ruleId: Rule, key: string | undefined, locations: Location[], confidence: Diagnostic['confidence'] = 'high', guidance?: [string,string]) {
      const [level, defaultMessage, defaultSuggestion] = rules[ruleId];
      const [message, suggestion] = guidance ?? [defaultMessage, defaultSuggestion];
      const severity = config.rules[ruleId] ?? level;
      if (severity !== 'off') diagnostics.push({scope:reportScope, ruleId, severity, confidence, key, message, suggestion, locations});
    }
    for (const {file} of groups.get(scope) ?? []) {
      const source = await project.read(file);
      if (source === undefined) throw new ScanError('A source file disappeared during the scan.');
      const sourcePath = relativeToSelection(file);
      const found = /\.(py|go)$/.test(file) ? scanPythonGo(source, sourcePath) : scanSource(source, sourcePath);
      for (const ref of found.references) lookup(ref.key).references.push(ref);
      for (const loc of found.dynamic) { dynamic.push(loc); issue('ED012', undefined, [loc]); }
    }
    const contractFile = scoped(config.contract ?? 'envdoctor.contract.json');
    const contractPath = relativeToSelection(contractFile);
    const contractText = await project.read(contractFile);
    if (config.contract && contractText === undefined && (index.size || scope === '.')) {
      throw new ScanError('Missing configured contract: ' + contractPath);
    }
    if (contractText !== undefined) configuration.push({path: contractPath, role: 'contract'});
    const contract = parseJson(contractSchema, contractText ?? '{"version":1,"variables":{}}', contractPath);
    const contracts = new Map(Object.entries(contract.variables));
    for (const [key, c] of contracts) {
      if (c.requiredIn?.some(p => !Object.hasOwn(config.profiles, p))) {
        throw new ScanError('Unknown requiredIn profile in ' + contractPath);
      }
      lookup(key).type = c.type;
    }
    for (const key of config.externalVariables[profile] ?? []) lookup(key).external = true;
    const exampleLocations = new Map<string, Location>();
    for (const name of [config.exampleFile, ...(options.contractOnly ? [] : files)]) {
      const file = scoped(name);
      const source = await project.read(file);
      if (source === undefined) continue;
      const isTemplate = name === config.exampleFile;
      const inputPath = relativeToSelection(file);
      configuration.push({path: inputPath, role: isTemplate ? 'template' : 'profile'});
      envFiles++;
      const {entries, errors} = parseEnv(source, inputPath);
      for (const loc of errors) issue('ED013', undefined, [loc]);
      const seen = new Set<string>();
      for (const entry of entries) {
        const {key, location, value} = entry;
        const variable = lookup(key);
        if (seen.has(key)) issue('ED004', key, [location]);
        seen.add(key);
        if (isTemplate) {
          variable.documented = true;
          exampleLocations.set(key, location);
        } else {
          values.set(key, entry);
          variable.definitions.push({location, isEmpty:value === ''});
        }
      }
    }
    for (const v of [...index.values()].sort((a,b) => a.key.localeCompare(b.key))) {
      const {key} = v;
      const c = contracts.get(key);
      const entry = values.get(key);
      const loc = v.references[0]?.location ?? entry?.location ?? exampleLocations.get(key) ?? {file:contractPath,line:1,column:1};
      v.required = c ? !!(c.required || c.requiredIn?.includes(profile)) : v.references.some(r => !r.hasFallback);
      if (options.contractOnly) {
        if (v.references.length && !c) {
          issue('ED001', key, [loc], 'high', ['Referenced variable is missing from the contract',
            'Declare the variable in the contract for this scope.']);
        }
      } else {
        if (v.required && !entry && !v.external) issue('ED001', key, [loc]);
        if (v.required && entry?.value === '') issue('ED005', key, [entry.location]);
        if (entry && c && !(v.required && entry.value === '')) {
          const result = validate(entry.value, c);
          if (result) issue(result, key, [entry.location]);
        }
        if (entry && !v.references.length) issue('ED002', key, [entry.location], dynamic.length ? 'low' : 'medium');
      }
      if (!v.documented) issue('ED003', key, [loc]);
      if (!/^[A-Z_][A-Z0-9_]*$/.test(key)) issue('ED006', key, [loc]);
      if (c?.secret && /^(VITE_|NEXT_PUBLIC_|PUBLIC_|REACT_APP_)/.test(key)) issue('ED009', key, [loc]);
      variables.push(v);
    }
  }
  return {schemaVersion:1 as const, profile, contractOnly:!!options.contractOnly, durationMs:Math.round(performance.now()-start),
    scannedFiles:sources.length, envFiles, variables, diagnostics,
    inputs: {configuration, sourceFiles: sources.map(({file}) => relativeToSelection(file)),
      profileFiles: options.contractOnly ? [] : files}};
}
