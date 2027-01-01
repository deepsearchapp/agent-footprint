import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const cli = (...args) => spawnSync(process.execPath, ['src/cli.js', ...args], {encoding: 'utf8'})
const utf16 = text => Buffer.from('\uFEFF' + text.replaceAll('\n', '\r\n'), 'utf16le')
const powershell = command => spawnSync('powershell.exe', ['-NoProfile', '-Command',
  '[Console]::OutputEncoding = [Text.Encoding]::GetEncoding(437); node src/cli.js ' + command + '; exit $LASTEXITCODE'], {encoding: 'utf8'})
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'agent-footprint-'))
  t.after(() => rmSync(dir, {recursive: true}))
  return name => join(dir, name)
}

test('the demo output in the README is the real one', () => {
  const {stdout, status} = cli('demo')
  assert.equal(status, 0)
  assert.ok(readFileSync('README.md', 'utf8').includes('```text\n' + stdout + '```'), 'Update the README')
  assert.equal(cli('check', 'examples/list.json').stdout, stdout)
})

test('JSON output has the hidden ID that ties the two sites', () => {
  const report = JSON.parse(cli('demo', '--json').stdout)
  assert.deepEqual([report.version, report.review, report.pages.length], [1, 4, 4])
  const {kind, pages, hidden, review} = report.findings.find(({by}) => by === 'tracker')
  assert.deepEqual([kind, pages, hidden, review], ['tie', ['crumbs.example', 'marafinch.example'], true, true])
})

test('init writes a private file once', t => {
  const path = workspace(t)('me.json')
  assert.equal(cli('init', path, 'https://a.example').status, 2)
  assert.ok(!existsSync(path))
  const {status, stdout} = cli('init', path, 'https://a.example', 'https://b.example/you', '--mine')
  assert.equal(status, 0)
  assert.match(stdout, /2 pages/)
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600)
  const before = readFileSync(path, 'utf8')
  assert.match(cli('init', path, 'https://c.example', '--mine').stderr, /already exists/)
  assert.equal(readFileSync(path, 'utf8'), before)
})

test('init says if a commit could include the list', t => {
  const file = workspace(t)
  const git = (...args) => spawnSync('git', ['-C', file('.'), ...args], {encoding: 'utf8'})
  const wrote = name => cli('init', file(name), 'https://a.example', '--mine').stdout
  assert.doesNotMatch(wrote('outside.json'), /Git/)
  assert.equal(git('init', '-q').status, 0)
  assert.match(wrote('open.json'), /Git doesn’t ignore it here/)
  writeFileSync(file('.gitignore'), '*.json')
  assert.doesNotMatch(wrote('ignored.json'), /Git/)
})

test('exit codes separate a finished check, something to review and an error', t => {
  const file = workspace(t)
  assert.equal(cli('check', 'examples/list.json').status, 0)
  assert.equal(cli('check', 'examples/list.json', '--fail-on-review').status, 1)
  assert.equal(cli('check', 'missing.json').status, 2)
  const report = JSON.parse(cli('demo', '--json').stdout)
  writeFileSync(file('new.json'), JSON.stringify(report))
  report.findings = report.findings.filter(({by}) => by !== 'tracker')
  writeFileSync(file('old.json'), JSON.stringify(report))
  assert.match(cli('compare', file('old.json'), file('new.json')).stdout, /1 new finding · 0 gone · 0 unknown[^]*Same tracking ID/)
  assert.equal(cli('compare', file('old.json'), file('new.json')).status, 0)
  assert.equal(cli('compare', file('old.json'), file('new.json'), '--fail-on-new').status, 1)
  assert.equal(cli('compare', file('new.json'), file('old.json'), '--fail-on-new').status, 0)
})

test('files saved as UTF-16 or with a byte order mark are read', t => {
  const file = workspace(t)
  const report = cli('demo', '--json').stdout
  writeFileSync(file('plain.json'), report)
  for (const bytes of [utf16(report), Buffer.from('\uFEFF' + report)]) {
    writeFileSync(file('saved.json'), bytes)
    assert.match(cli('compare', file('saved.json'), file('plain.json')).stdout, /0 new findings · 0 gone · 0 unknown/)
  }
  writeFileSync(file('saved.json'), utf16(report.slice(0, 200)))
  assert.match(cli('compare', file('saved.json'), file('plain.json')).stderr, /saved\.json is not valid JSON/)
})

test('a report saved in Windows PowerShell keeps its text', {skip: process.platform !== 'win32'}, t => {
  const path = workspace(t)('saved.json')
  const {status, stderr} = powershell("demo --json > '" + path + "'")
  assert.equal(status, 0, stderr)
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf16le').slice(1)).findings, JSON.parse(cli('demo', '--json').stdout).findings)
  assert.match(cli('compare', path, path).stdout, /0 new findings · 0 gone · 0 unknown/)
})

test('mistyped commands and options are refused', () => {
  for (const args of [['nope'], ['constructor'], ['check'], ['check', 'a', 'b'], ['demo', 'extra'], ['demo', '--mine'], ['compare', 'a'],
    ['init', 'only.json', '--mine'], ['check', 'examples/list.json', '--fail'], ['check', 'package.json'], ['compare', 'package.json', 'package.json']]) {
    const {status, stdout, stderr} = cli(...args)
    assert.equal(status, 2, args.join(' '))
    assert.equal(stdout, '')
    assert.match(stderr, /^agent-footprint: /)
  }
  const {status, stdout, stderr} = cli('check', 'missing.json', '--json')
  assert.deepEqual([status, stderr], [2, ''])
  assert.match(JSON.parse(stdout).error, /missing\.json/)
})

test('a page cannot control the terminal', t => {
  const file = workspace(t)
  writeFileSync(file('page.html'), '<b itemprop="name">Mara\u001b[2J \u202eFinch</b>' + '<p>ordinary words</p>'.repeat(20))
  writeFileSync(file('list.json'), JSON.stringify({version: 1, mine: true, key: 'a key used only in tests', profiles: [{url: 'https://a.example', file: 'page.html'}]}))
  const {stdout, status} = cli('check', file('list.json'))
  assert.equal(status, 0)
  assert.match(stdout, /Mara/)
  assert.doesNotMatch(stdout, /[\u001b\u202e]/)
})

test('the versions agree', () => {
  const {version} = JSON.parse(readFileSync('package.json', 'utf8'))
  assert.equal(cli('--version').stdout.trim(), version)
  for (const path of ['README.md', 'src/read.js', 'src/cli.js']) assert.ok(readFileSync(path, 'utf8').includes(version), path)
})

const needsProxySupport = !process.allowedNodeEnvironmentFlags.has('--use-env-proxy') && 'needs Node.js 22.21'
test('the proxy from the environment is used, and a blocked site is named', {skip: needsProxySupport}, async t => {
  const list = workspace(t)('me.json')
  cli('init', list, 'https://you.example/', '--mine')
  const asked = []
  const proxy = createServer().on('connect', (request, socket) => {
    asked.push(request.url)
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
  })
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve))
  const address = '127.0.0.1:' + proxy.address().port
  const env = {...process.env, https_proxy: address, HTTPS_PROXY: address, no_proxy: '', NO_PROXY: '', NODE_USE_ENV_PROXY: ''}
  const run = promisify(execFile)(process.execPath, ['src/cli.js', 'check', list], {env})
  const {code = 0, stdout} = await run.catch(error => error)
  proxy.close()
  assert.deepEqual(asked, ['you.example:443'])
  assert.equal(code, 0)
  assert.match(stdout, /Not read\. Could not connect: .*403/)
})

const blocked = 'data:text/javascript,globalThis.fetch=async()=>new Response("",{status:403,headers:{"x-deny-reason":"host_not_allowed"}})'
test('a proxy that answers in place of the site is recognized', t => {
  const list = workspace(t)('me.json')
  cli('init', list, 'https://you.example/', '--mine')
  const {status, stdout} = spawnSync(process.execPath, ['--import', blocked, 'src/cli.js', 'check', list], {encoding: 'utf8'})
  assert.equal(status, 0)
  assert.match(stdout, /Not read\. Could not connect: a proxy blocked the request/)
})

test('a command ends with its answer or when it is stopped, even if the proxy never answers', {skip: needsProxySupport}, async t => {
  const list = workspace(t)('me.json')
  cli('init', list, 'https://you.example/', '--mine')
  const proxy = createServer().on('connect', (request, socket) => {
    socket.on('error', () => {})
    t.after(() => socket.destroy())
  })
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve))
  t.after(() => proxy.close())
  const address = '127.0.0.1:' + proxy.address().port
  const env = {...process.env, https_proxy: address, HTTPS_PROXY: address, no_proxy: '', NO_PROXY: '', NODE_USE_ENV_PROXY: ''}
  const args = ['src/cli.js', 'check', list]
  const soon = 'data:text/javascript,const{timeout}=AbortSignal;AbortSignal.timeout=()=>timeout.call(AbortSignal,500)'
  const run = promisify(execFile)(process.execPath, ['--import', soon, ...args], {env, timeout: 10000})
  const {code = 0, stdout} = await run.catch(error => error)
  assert.equal(code, 0)
  assert.match(stdout, /No answer after 20 seconds/)

  // Windows can't replace one process with another, so there the second one goes on for a while.
  if (process.platform === 'win32') return
  const child = spawn(process.execPath, args, {env})
  await once(proxy, 'connect')
  child.kill('SIGKILL')
  // The output stays open as long as any process can write to it.
  await once(child, 'close', {signal: AbortSignal.timeout(5000)})
})
