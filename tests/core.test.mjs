import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { analyzeProject } from '../dist/core/src/index.js';
import { scanSource } from '../dist/core/src/adapter.js';
import { parseEnv } from '../dist/core/src/env.js';
import { validate } from '../dist/core/src/rules.js';

async function fixture(t, files) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'envdoctor-'));
  t.after(() => rm(dir, {recursive:true, force:true}));
  for (const [name, content] of Object.entries(files)) {
    const dest = path.join(dir, name);
    await mkdir(path.dirname(dest), {recursive:true});
    await writeFile(dest, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}

for (const [type, valid, invalid, extra] of [
  ['integer',['0','-2','+42'],['','1e2','1.2','0xf','9007199254740992','NaN']],
  ['number',['0','-1.0','1e3','.5','2.'],['','false','1a','Infinity','0x10','1e309']],
  ['boolean',['true','false'],['0','1','yes','TRUE','False','']],
  ['url',['https://example.com','postgres://localhost/db'],['relative','//example.com','/','']],
  ['email',['a@b.co','a.b@c.d'],['@c.co','b@','b@@c.d','b @c.d','']],
  ['enum',['red','green'],['blue','Green','',' green'],{values:['red','green']}],
  ['regex',['ABC','Q'],['abc','','AB2','123'],{pattern:'^[A-Z]+$'}],
  ['integer',['1','2','3'],['0','4','-1'],{min:1,max:3}],
  ['string',['','1','true','white space','🎵'],[]]
]) {
  for (const input of valid) test(type + ' accepts ' + JSON.stringify(input), () => {
    assert.equal(validate(input, {type,...extra}), undefined);
  });
  for (const input of invalid) test(type + ' rejects ' + JSON.stringify(input), () => {
    assert.ok(validate(input, {type,...extra}));
  });
}

for (const [source, expected] of [
  ['PORT=abc#123', 'abc'], ['PORT=#abc', ''], ['PORT=abc #123', 'abc'], ['PORT="abc#123"', 'abc#123'],
  ['PORT=`3000`', '3000'], ['PORT=`a#b` # comment', 'a#b'], ['PORT=`a\nb`', 'a\nb'],
  ['export PORT=123 # comment','123'], ['PORT=',''], ['PORT=""',''],
  ['  PORT = a b   ','a b'], ["PORT='x#y' # end",'x#y'],
  ['PORT="a\nb"','a\nb'], ['PORT="a\\nb"','a\nb'], ['\uFEFFPORT=3\r\n','3'],
  ['# comment\n\nPORT=42','42'], ['PORT=$OTHER','$OTHER'],
  ['PORT="a\\"b"','a"b']
]) test('dotenv parses ' + JSON.stringify(source), () => {
  const parsed = parseEnv(source, '.env');
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.entries[0].value, expected);
});

for (const input of ['broken','PORT=`unclosed','PORT="open','PORT="closed" trailing','99=bad','export PORT']) {
  test('dotenv rejects ' + input, () => assert.equal(parseEnv(input,'.env').errors.length, 1));
}

for (const [expression, fallback] of [
  ['(process.env.PORT as string | undefined) ?? "3"', true],
  ['(process.env.PORT satisfies string | undefined) || "3"', true],
  ['process.env.PORT! ?? "3"', true], ['(<string>process.env.PORT) ?? "3"', true],
  ['(process.env.PORT as string)!', false], ['other ?? (process.env.PORT as string)', false],
  ['process.env.PORT',false], ['process.env["PORT"]',false], ['import.meta.env.PORT',false],
  ['process.env.PORT ?? "3"',true], ['process.env.PORT || "3"',true],
  ['const { PORT: port } = process.env',false], ['const { PORT = "3" } = process.env',true],
  ['(process.env.PORT) ?? "3"',true], ['process.env?.PORT',false]
]) test('AST ' + expression, () => {
  const {references} = scanSource(expression,'src/config.ts');
  assert.deepEqual(references.map(r => [r.key,r.hasFallback,r.location.line]), [['PORT',fallback,1]]);
});

test('AST distinguishes dynamic access, literals, writes and comments', () => {
  const scan = scanSource('// process.env.A\n"process.env.B"; process.env.WRITE = 2; process.env[key]', 'x.js');
  assert.deepEqual(scan.references, []);
  assert.equal(scan.dynamic[0].line, 2);
});

test('diagnostics preserve locations, effective profile precedence and confidentiality', async t => {
  const secret = 'SENSITIVE_TEST_SENTINEL';
  const dir = await fixture(t, {
    'src/main.ts':'process.env.PORT; process.env.MISSING; process.env.EMPTY; process.env[key]; process.env.EXTERNAL;',
    '.env':'PORT=8888\nOLD='+secret+'\nEMPTY=\nbadName=1\nVITE_SECRET=x\nCONTACT=x',
    '.env.local':'PORT=2\nPORT='+secret+'\nmalformed '+secret,
    '.env.example':'MISSING=example-only\nPORT=\nEMPTY=\nEXTERNAL=',
    'envdoctor.config.json':{version:1,externalVariables:{development:['EXTERNAL']}},
    'envdoctor.contract.json':{version:1,variables:{PORT:{type:'integer'},VITE_SECRET:{secret:true},CONTACT:{type:'email'}}}
  });
  const result = await analyzeProject({path:dir});
  assert.ok(!JSON.stringify(result).includes(secret));
  const ids = new Set(result.diagnostics.map(d => d.ruleId));
  for (const id of ['ED001','ED002','ED003','ED004','ED005','ED006','ED007','ED009','ED011','ED012','ED013']) assert.ok(ids.has(id), id);
  assert.deepEqual(result.diagnostics.filter(d=>d.ruleId==='ED001').map(d=>d.key),['MISSING']);
  assert.equal(result.diagnostics.find(d=>d.ruleId==='ED007').locations[0].line,2);
  assert.equal(result.diagnostics.find(d=>d.ruleId==='ED002').confidence,'low');
});

test('example values never satisfy runtime requirements and requiredIn respects profile', async t => {
  const dir = await fixture(t, {'.env.example':'QUEUE=x',
    'envdoctor.contract.json':{version:1,variables:{QUEUE:{requiredIn:['production']}}}});
  assert.equal((await analyzeProject({path:dir})).diagnostics.length,0);
  assert.equal((await analyzeProject({path:dir,profile:'production'})).diagnostics[0].ruleId,'ED001');
});

test('profile aliases defer to exact configured names and use the resolved profile for validation', async t => {
  const dir = await fixture(t, {
    'envdoctor.config.json': {
      version: 1,
      profiles: {development: ['development.env'], dev: ['dev.env'], prod: ['prod.env'], testing: ['tests.env']},
      externalVariables: {prod: ['HOST']}
    },
    'envdoctor.contract.json': {version: 1, variables: {HOST: {requiredIn: ['prod']}}},
    '.env.example': 'HOST='
  });
  for (const name of ['development', 'dev']) {
    const report = await analyzeProject({path: dir, profile: name});
    assert.equal(report.profile, name);
    assert.deepEqual(report.inputs.profileFiles, [name + '.env']);
  }
  const production = await analyzeProject({path: dir, profile: 'production'});
  assert.equal(production.profile, 'prod');
  assert.equal(production.variables[0].required, true);
  assert.equal(production.variables[0].external, true);
  assert.deepEqual(production.diagnostics, []);
  const testing = await analyzeProject({path: dir, profile: 'test'});
  assert.equal(testing.profile, 'testing');
  assert.deepEqual(testing.inputs.profileFiles, ['tests.env']);
});

test('packages use independent definitions and root gitignore skips generated sources', async t => {
  const dir = await fixture(t, {'packages/a/package.json':{},'packages/a/x.ts':'process.env.A',
    'packages/b/package.json':{},'packages/b/.env':'A=demo','.gitignore':'ignored/','ignored/x.ts':'process.env.BAD'});
  const report = await analyzeProject({path:dir});
  assert.equal(report.scannedFiles,1);
  assert.deepEqual(report.variables.map(v=>[v.scope,v.key]),[['packages/a','A'],['packages/b','A']]);
  assert.ok(report.diagnostics.some(d=>d.ruleId==='ED001' && d.scope==='packages/a'));
});

test('contract-only checks references without opening runtime configuration', async t => {
  const dir = await fixture(t, {'x.js':'process.env.DEP; process.env.OTHER','.env.example':'DEP=\nOTHER=',
    'envdoctor.contract.json':{version:1,variables:{DEP:{required:true}}}});
  await mkdir(path.join(dir,'.env'));
  const report = await analyzeProject({path:dir,contractOnly:true});
  assert.deepEqual(report.diagnostics.map(d=>[d.ruleId,d.key]),[['ED001','OTHER']]);
});

for (const config of [{root:'..'}, {exampleFile:'/etc/passwd'}, {contract:'a/../../x'},
  {profiles:{development:['./.env.example']}}, {rules:{ED999:'warning'}}, {version:42}]) {
  test('rejects invalid configuration '+JSON.stringify(config), async t => {
    const dir = await fixture(t, {'envdoctor.config.json':{version:1,...config}});
    await assert.rejects(analyzeProject({path:dir}));
  });
}

test('rejects symlinked config and oversized source', async t => {
  const dir = await fixture(t, {'x.js':'x'.repeat(1048577)});
  await assert.rejects(analyzeProject({path:dir}), /size limit/);
  await symlink(path.join(dir,'x.js'),path.join(dir,'.env.example'));
  await assert.rejects(analyzeProject({path:dir,contractOnly:true}), /size limit|Symbolic/);
  await rm(path.join(dir,'x.js'));
  await writeFile(path.join(dir,'empty'),'');
  await symlink(path.join(dir,'empty'),path.join(dir,'envdoctor.config.json'));
  await assert.rejects(analyzeProject({path:dir}), /Symbolic/);
});

test('handles 1000 files with five megabytes of source', async t => {
  const files = {};
  for (let i=0;i<1000;i++) files['src/'+i+'.ts'] = 'process.env.PORT; //'+'x'.repeat(4980);
  files['.env'] = 'PORT=3';
  files['.env.example'] = 'PORT=';
  const dir = await fixture(t,files);
  const report = await analyzeProject({path:dir});
  assert.equal(report.scannedFiles,1000);
  assert.equal(report.variables[0].references.length,1000);
  assert.deepEqual(report.diagnostics,[]);
  t.diagnostic('Analysis took '+report.durationMs+' ms');
});

test('nested gitignore rules apply in order and stay inside their directory', async t => {
  const dir = await fixture(t, {
    '.gitignore': '*.generated.ts\n',
    'app/.gitignore': 'ignored/\n!keep.generated.ts\n',
    'app/keep.generated.ts': 'process.env.KEEP',
    'app/other.generated.ts': 'process.env.NO',
    'app/ignored/nested.ts': 'process.env.NO',
    'other/ignored/file.ts': 'process.env.SIBLING'
  });
  const report = await analyzeProject({path: dir});
  assert.deepEqual(report.variables.map(v => v.key), ['KEEP', 'SIBLING']);
  assert.equal(report.scannedFiles, 2);
});

test('a dangling link in a configured input fails the scan', async t => {
  const dir = await fixture(t, {});
  await symlink('missing-file', path.join(dir, '.env'));
  await assert.rejects(analyzeProject({path: dir}), /Symbolic/);
});

test('Vite built-ins need no local declaration, including in strict contract checks', async t => {
  const dir = await fixture(t, {'app.ts': [
    'import.meta.env.MODE; import.meta.env["BASE_URL"]; import.meta.env.PROD;',
    'const { DEV: dev, SSR } = import.meta.env;',
    'process.env.PROD; import.meta.env.VITE_ENDPOINT;'
  ].join('\n')});
  for (const contractOnly of [false, true]) {
    const report = await analyzeProject({path: dir, contractOnly});
    assert.deepEqual(report.variables.map(v => v.key), ['PROD', 'VITE_ENDPOINT']);
    assert.equal(report.variables[0].references.length, 1);
    assert.deepEqual(report.diagnostics.filter(d => d.ruleId === 'ED001').map(d => d.key), ['PROD', 'VITE_ENDPOINT']);
  }
});

test('Python and Go references, fallback semantics and isolated package scopes', async t => {
  const dir = await fixture(t, {
    'api/pyproject.toml': '',
    'api/main.py': [
      'import os as env',
      'from os import getenv as get',
      'from os import environ',
      'db = env.environ["DB"]',
      'port = get("PORT", "3000")',
      'mode = environ.get("MODE")',
      'env.environ["WRITE"] = "test"',
      'get(name)',
      '# env.getenv("COMMENT")'
    ].join('\n'),
    'worker/go.mod': 'module worker',
    'worker/main.go': 'package main\nimport sys "os"\nfunc main(){ sys.Getenv("PORT"); sys.LookupEnv("OPTION"); sys.Getenv(name) }',
    'worker/envdoctor.contract.json': {version:1,variables:{PORT:{required:true}}},
    'nested/.git': 'gitdir: elsewhere', 'nested/main.go': 'package nested',
    '.venv/lib/example.py': 'import os'
  });
  const report = await analyzeProject({path: dir, requireSources:true});
  assert.deepEqual(report.inputs.sourceFiles, ['api/main.py','worker/main.go']);
  assert.deepEqual(report.variables.map(v => [v.scope,v.key,v.required]),
    [['api','DB',true],['api','MODE',false],['api','PORT',false],['worker','OPTION',false],['worker','PORT',true]]);
  assert.deepEqual(report.variables[0].references[0].location, {file:'api/main.py',line:4,column:6});
  assert.equal(report.variables[0].references[0].language,'python');
  assert.equal(report.variables.at(-1).references[0].language,'go');
  assert.equal(report.diagnostics.filter(d => d.ruleId === 'ED012').length,2);
});

test('reported input locations and scopes resolve from the selected directory', async t => {
  const dir = await fixture(t, {
    'envdoctor.config.json': {version: 1, root: 'services'},
    'services/api/package.json': {},
    'services/api/index.ts': 'process.env.MISSING; process.env.PORT;',
    'services/api/.env': 'PORT=invalid',
    'services/api/envdoctor.contract.json': {version: 1, variables: {PORT: {type: 'integer'}, OTHER: {required: true}}}
  });
  const report = await analyzeProject({path: dir});
  assert.ok(report.variables.every(v => v.scope === 'services/api'));
  const location = key => report.diagnostics.find(d => d.key === key).locations[0].file;
  assert.equal(location('MISSING'), 'services/api/index.ts');
  assert.equal(location('OTHER'), 'services/api/envdoctor.contract.json');
  assert.equal(report.variables.find(v => v.key === 'PORT').definitions[0].location.file, 'services/api/.env');
  assert.equal(report.diagnostics.find(d => d.ruleId === 'ED007').locations[0].file, 'services/api/.env');
});

test('Python getenv handles reordered keyword arguments and dynamic keys', async t => {
  const dir = await fixture(t, {'app.py': [
    'from os import getenv',
    'getenv(default="LOCAL", key="HOST")',
    'getenv(default="LOCAL", key=current_key)'
  ].join('\n')});
  const report = await analyzeProject({path: dir});
  assert.deepEqual(report.variables.map(v => v.key), ['HOST']);
  assert.deepEqual(report.diagnostics.filter(d => d.ruleId === 'ED012').map(d => d.locations[0].line), [3]);
});

test('JS delete requires only the variables read by its computed index', () => {
  const {references} = scanSource('delete process.env.OLD; delete process.env[process.env.SELECTOR];', 'boot.js');
  assert.deepEqual(references.map(r => r.key), ['SELECTOR']);
});
