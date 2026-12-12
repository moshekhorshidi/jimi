import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const cli = (...args) => spawnSync(process.execPath,['dist/cli/src/index.js',...args],{encoding:'utf8'});
test('packaged CLI profiles, formats, help and tool failures', () => {
  const args = ['scan','--path','examples/service'];
  assert.equal(cli(...args,'--strict').status,0);
  const broken = cli(...args,'--profile','production','--format','json');
  assert.equal(broken.status,1);
  assert.deepEqual(JSON.parse(broken.stdout).diagnostics.map(d=>d.ruleId),['ED001','ED007']);
  for (const [alias, expected, status] of [
    ['dev', 'development', 0], ['prod', 'production', 1], ['testing', 'test', 1]
  ]) {
    const result = cli(...args, '--profile', alias, '--format', 'json');
    assert.equal(result.status, status);
    const report = JSON.parse(result.stdout);
    assert.equal(report.profile, expected);
    if (alias === 'testing') assert.deepEqual(report.inputs.profileFiles, ['.env', '.env.test', '.env.test.local']);
  }
  assert.equal(cli(...args,'--contract-only','--strict').status,0);
  assert.equal(cli(...args,'--profile','unknown').status,2);
  assert.equal(cli(...args,'--format','invalid').status,2);
  assert.equal(cli('explain','ED003').status,0);
  assert.equal(cli('--help').status,0);
});
test('strict warnings, severity overrides and redacted parse failures', t => {
  const dir = mkdtempSync(path.join(os.tmpdir(),'envdoctor-cli-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(path.join(dir,'.env'),'OLD=PRIVATE_SENTINEL');
  const args = ['scan','--path',dir];
  assert.equal(cli(...args).status,0);
  const strict = cli(...args,'--strict');
  assert.equal(strict.status,1);
  assert.doesNotMatch(strict.stdout + strict.stderr,/PRIVATE_SENTINEL/);
  const file = path.join(dir,'envdoctor.config.json');
  writeFileSync(file,JSON.stringify({version:1,rules:{ED002:'off',ED003:'info'}}));
  assert.equal(cli(...args,'--strict').status,0);
  writeFileSync(file,'PRIVATE_SENTINEL invalid');
  const broken = cli(...args);
  assert.equal(broken.status,2);
  assert.doesNotMatch(broken.stderr+broken.stdout,/PRIVATE_SENTINEL/);
});

test('reports the files actually read with custom profile names and a configured root', t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'envdoctor-inputs-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  writeFileSync(path.join(dir, 'envdoctor.config.json'), JSON.stringify({
    version: 1, root: 'service', defaultProfile: 'staging',
    profiles: {staging: ['missing.conf', 'runtime.conf']},
    exampleFile: 'template.conf', contract: 'contract.json'
  }));
  mkdirSync(path.join(dir, 'service'));
  for (const [name, content] of Object.entries({
    'app.js': 'process.env.PORT;',
    'template.conf': 'PORT=',
    'contract.json': '{"version":1,"variables":{"PORT":{"required":true}}}',
    'runtime.conf': 'PORT=PRIVATE_SENTINEL'
  })) writeFileSync(path.join(dir, 'service', name), content);
  const args = ['scan', '--path', dir];
  const terminal = cli(...args);
  assert.equal(terminal.status, 0);
  assert.match(terminal.stdout, /service\/runtime\.conf \(Profile values\)/);
  assert.match(terminal.stdout, /service\/template\.conf \(Documentation template\)/);
  assert.match(terminal.stdout, /Source files read\n  service\/app\.js/);
  assert.doesNotMatch(terminal.stdout, /missing\.conf \(Profile values\)|PRIVATE_SENTINEL/);
  const json = cli(...args, '--format', 'json');
  assert.doesNotMatch(json.stdout, /PRIVATE_SENTINEL/);
  assert.deepEqual(JSON.parse(json.stdout).inputs, {
    configuration: [
      {path: 'envdoctor.config.json', role: 'config'},
      {path: 'service/contract.json', role: 'contract'},
      {path: 'service/template.conf', role: 'template'},
      {path: 'service/runtime.conf', role: 'profile'}
    ],
    sourceFiles: ['service/app.js'],
    profileFiles: ['missing.conf', 'runtime.conf']
  });
  const contractOnly = cli(...args, '--contract-only');
  assert.equal(contractOnly.status, 0);
  assert.match(contractOnly.stdout, /Profile value files skipped/);
  assert.doesNotMatch(contractOnly.stdout, /runtime\.conf/);
});

test('CI can require source inputs while config-only projects still scan by default', t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'envdoctor-empty-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const args = ['scan', '--path', dir, '--strict', '--format', 'json'];
  assert.equal(JSON.parse(cli(...args).stdout).scannedFiles, 0);
  const empty = cli(...args, '--require-sources');
  assert.equal(empty.status, 2);
  assert.equal(empty.stdout, '');
  assert.match(empty.stderr, /No supported/);
  writeFileSync(path.join(dir, 'app.js'), 'export const ready = true;');
  assert.equal(cli(...args, '--require-sources').status, 0);
});
