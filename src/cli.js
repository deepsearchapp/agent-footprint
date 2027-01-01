#!/usr/bin/env node
import './proxy.js'
import { spawnSync } from 'node:child_process'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, stripVTControlCharacters } from 'node:util'
import { check, create } from './list.js'
import { render, renderChanges } from './render.js'
import { audit, compare } from './report.js'

const help = `Agent Footprint 1.1.3 · What do your own public pages give away?

  agent-footprint demo [--json]
  agent-footprint init LIST.json URL... --mine
  agent-footprint check LIST.json [--json] [--fail-on-review]
  agent-footprint compare OLD.json NEW.json [--json] [--fail-on-new]

  init      Write a list of your own pages. --mine confirms they are yours
  check     Read each page as a signed-out visitor and report what it shows
  compare   See what appeared or went away between two saved reports

Only check contacts the network, and only the pages in your list. Emails, phone
numbers, street addresses, birthdays and your private words are always masked.
Exit 0 finished · 1 something to review or new (--fail-on-…) · 2 error`

function load(path) {
  let bytes
  try {
    const stat = statSync(path)
    check(stat.isFile() && stat.size <= 16 * 1024 * 1024)
    bytes = readFileSync(path)
  } catch { throw new Error('Could not read ' + path + ' (JSON files up to 16 MiB)') }
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8'
  try { return JSON.parse(new TextDecoder(encoding).decode(bytes)) } catch { throw new Error(path + ' is not valid JSON') }
}

const example = fileURLToPath(new URL('../examples/list.json', import.meta.url))
const printable = text => stripVTControlCharacters(text).replace(/[\p{Cc}\p{Cf}]/gu, c => c === '\n' ? c : '�')
const json = data => {
  const text = JSON.stringify(data, null, 2)
  console.log(process.platform !== 'win32' || process.stdout.isTTY ? text :
    text.replace(/[^\0-\x7f]/g, c => '\\u' + c.charCodeAt().toString(16).padStart(4, '0')))
}
const options = {demo: ['json'], init: ['mine'], check: ['json', 'fail-on-review'], compare: ['json', 'fail-on-new']}

async function main(argv) {
  const boolean = {type: 'boolean'}
  const {values, positionals: [action, ...files]} = parseArgs({args: argv, allowPositionals: true, options: {
    json: boolean, mine: boolean, 'fail-on-review': boolean, 'fail-on-new': boolean, help: {type: 'boolean', short: 'h'}, version: boolean
  }})
  if (values.version) return console.log('1.1.3')
  if (values.help || !argv.length) return console.log(help)
  const counts = {demo: files.length === 0, init: files.length >= 2, check: files.length === 1, compare: files.length === 2}
  check(Object.hasOwn(options, action ?? '') && counts[action] && Object.keys(values).every(option => options[action].includes(option)),
    'Unexpected arguments. See agent-footprint --help')

  if (action === 'init') {
    const [path, ...urls] = files
    const list = create(urls, values.mine)
    try { writeFileSync(path, JSON.stringify(list, null, 2) + '\n', {flag: 'wx', mode: 0o600}) }
    catch (error) { throw new Error(error.code === 'EEXIST' ? path + ' already exists' : 'Could not write ' + path) }
    // Status 1 means that the file is in a repository and not ignored there.
    const {status} = spawnSync('git', ['-C', dirname(resolve(path)), 'check-ignore', '-q', basename(path)])
    return console.log(printable('Wrote ' + path + ' with ' + urls.length + (urls.length === 1 ? ' page' : ' pages') + '. Keep it private.' +
      (status === 1 ? ' Git doesn’t ignore it here, so a commit could include it.' : '')))
  }
  if (action === 'compare') {
    const changes = compare(...files.map(load))
    if (values.json) json(changes)
    else console.log(printable(renderChanges(changes)))
    if (values['fail-on-new'] && changes.added.length) process.exitCode = 1
    return
  }
  const path = action === 'demo' ? example : files[0]
  const report = await audit(load(path), dirname(resolve(path)), name => {
    if (action === 'check' && process.stderr.isTTY) console.error(printable('Reading ' + name))
  })
  if (values.json) json(report)
  else console.log(printable(render(report)))
  if (values['fail-on-review'] && report.review) process.exitCode = 1
}

const argv = process.argv.slice(2)
main(argv).catch(error => {
  if (['demo', 'check', 'compare'].includes(argv[0]) && argv.includes('--json')) json({version: 1, error: error.message})
  else console.error(printable('agent-footprint: ' + error.message))
  process.exitCode = 2
}).finally(() => {
  // A proxy can keep the connection of a request that timed out for minutes, and Node.js would wait for that.
  process.stdout.write('', () => process.exit())
})
