#!/usr/bin/env node
import { createRequire } from 'node:module';
import { Command, CommanderError, Option } from 'commander';
import { analyzeProject, rules, ScanError } from '../../core/src/index.js';

const { version } = createRequire(import.meta.url)('../../../package.json') as {version: string};
const cli = new Command().name('envdoctor').description('Your environment. Diagnosed.').version(version).exitOverride();
cli.command('scan').description('Analyze a project locally')
  .option('--path <directory>', 'project directory', '.')
  .option('--profile <name>', 'environment profile')
  .addOption(new Option('--format <format>').choices(['terminal','json']).default('terminal'))
  .option('--require-sources', 'fail if no JavaScript or TypeScript source files match')
  .option('--strict', 'fail on warnings')
  .option('--contract-only', 'check source against the contract and template without opening profile files')
  .action(async options => {
    const report = await analyzeProject(options);
    const errors = report.diagnostics.filter(d => d.severity === 'error').length;
    const warnings = report.diagnostics.filter(d => d.severity === 'warning').length;
    if (options.format === 'json') console.log(JSON.stringify(report, null, 2));
    else {
      console.log('EnvDoctor | ' + report.profile + ' | ' + report.scannedFiles + ' source files | ' + report.variables.length + ' variables');
      for (const d of report.diagnostics) {
        const loc = d.locations[0];
        console.log(d.severity.toUpperCase(), d.ruleId, d.key ?? '', d.message, '(' + loc.file + ':' + loc.line + ':' + loc.column + ')');
        console.log('  ' + d.suggestion);
      }
      console.log(errors + ' errors, ' + warnings + ' warnings');
    }
    process.exitCode = errors || (options.strict && warnings) ? 1 : 0;
  });
cli.command('explain <id>').description('Describe a diagnostic and its suggested fix').action(id => {
  if (!Object.hasOwn(rules, id)) throw new ScanError('Unknown diagnostic ID.');
  console.log(id, ...rules[id as keyof typeof rules]);
});
try { await cli.parseAsync(); }
catch (error) {
  if (error instanceof CommanderError) process.exitCode = error.exitCode ? 2 : 0;
  else {
    console.error(error instanceof ScanError ? error.message : 'Unable to complete the scan. Check project paths, permissions and input limits.');
    process.exitCode = 2;
  }
}
