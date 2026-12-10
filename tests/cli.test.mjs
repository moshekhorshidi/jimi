import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const cli = (...args) => spawnSync(process.execPath,['dist/cli/src/index.js',...args],{encoding:'utf8'});
test('packaged CLI profiles, formats, help and tool failures', () => {
  const args = ['scan','--path','examples/service'];
  assert.equal(cli(...args,'--strict').status,0);
  const broken = cli(...args,'--profile','production','--format','json');
  assert.equal(broken.status,1);
  assert.deepEqual(JSON.parse(broken.stdout).diagnostics.map(d=>d.ruleId),['ED001','ED007']);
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

test('CI can require source inputs while config-only projects still scan by default', t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'envdoctor-empty-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const args = ['scan', '--path', dir, '--strict', '--format', 'json'];
  assert.equal(JSON.parse(cli(...args).stdout).scannedFiles, 0);
  const empty = cli(...args, '--require-sources');
  assert.equal(empty.status, 2);
  assert.equal(empty.stdout, '');
  assert.match(empty.stderr, /No JavaScript or TypeScript/);
  writeFileSync(path.join(dir, 'app.js'), 'export const ready = true;');
  assert.equal(cli(...args, '--require-sources').status, 0);
});
