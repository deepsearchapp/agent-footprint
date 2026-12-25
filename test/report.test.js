import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { address, create, handle, validate } from '../src/list.js'
import { parse } from '../src/page.js'
import { render, renderChanges } from '../src/render.js'
import { compare, examine, mask } from '../src/report.js'

const filler = '<p>' + 'Some ordinary words about bread. '.repeat(5) + '</p>'
// pages: {address: [html, settings]}
function report(pages, extra = {}, statuses = {}) {
  const profiles = Object.entries(pages).map(([url, [, settings]]) => ({url: 'https://' + url, ...settings}))
  const list = validate({version: 1, mine: true, key: 'a key used only in tests', private: [], profiles, ...extra})
  return examine(list, Object.entries(pages).map(([url, [html]]) => ({name: address('https://' + url).name, url: 'https://' + url,
    status: 'read', saved: true, commits: [], ...statuses[url] ? {status: statuses[url], reason: 'Test'} : parse(html + filler, 'https://' + url)})))
}
const ties = (a, b, urls = ['real.example', 'apart.example']) => report({[urls[0]]: [a, {}], [urls[1]]: [b, {apart: true}]})
  .findings.filter(finding => finding.kind === 'tie').map(({by, hidden, review}) => [by, hidden, review])

test('each way to connect two pages is found', () => {
  const name = '<b itemprop="name">Mara Finch</b>'
  assert.deepEqual(ties('', '<a href="http://www.real.example/about">x</a>'), [['link', false, true]])
  assert.deepEqual(ties('', '<!-- https://real.example -->'), [['link', true, true]])
  assert.deepEqual(ties(name, '<p>© 2026 MARA FINCH.'), [['name', false, true]])
  assert.deepEqual(ties(name, '<meta name="generator" content="by Mara Finch">'), [['name', true, true]])
  assert.deepEqual(ties('<p>me@mail.example', '<p>me@mail.example'), [['email', false, true]])
  assert.deepEqual(ties('<p>me@mail.example', '<!-- me@mail.example -->'), [['email', true, true]])
  assert.deepEqual(ties('', '<p>shop@real.example'), [['email', false, true]])
  assert.deepEqual(ties('<p>+1 202-555-0142', '<p>+1 (202) 555-0142'), [['phone', false, true]])
  assert.deepEqual(ties('<script>"UA-12345678-1"</script>', '<script>"UA-12345678-2"</script>'), [['tracker', true, true]])
  assert.deepEqual(ties('', '', ['a.example/marafinch', 'b.example/@MaraFinch']), [['username', false, true]])
})

test('a Gravatar made from an email on another page ties the two', () => {
  for (const type of ['md5', 'sha256']) {
    const hash = createHash(type).update('me@mail.example').digest('hex')
    assert.deepEqual(ties('<p>me@mail.example', `<img src="https://secure.gravatar.com/avatar/${hash}?s=80">`), [['picture', true, true]])
  }
})

test('coincidences are not ties', () => {
  assert.deepEqual(ties('<b itemprop="name">Mara</b>', '<p>Mara went home'), [], 'one word is not a full name')
  assert.deepEqual(ties('<b itemprop="name">Mara Finch</b>', '<p>Tamara Finchley'), [])
  assert.deepEqual(ties('', '<p>https://unreal.example https://real.example.org'), [])
  const shared = '<script>"G-ABCDEFGH12"</script><p>help@service.example'
  assert.deepEqual(ties(shared, shared, ['service.example/one', 'service.example/two']), [], 'both come from the service')
  assert.deepEqual(ties(shared, shared, ['one.github.io', 'two.github.io']).map(([by]) => by), ['email', 'tracker'], 'free hosts add no ID')
})

test('pages that are not kept apart only report links, without a warning', () => {
  const {findings, review} = report({'a.example': ['<b itemprop="name">Mara Finch</b><a href="https://b.example">b</a>', {}], 'b.example': ['<b itemprop="name">Mara Finch</b>', {}]})
  assert.deepEqual(findings.filter(({kind}) => kind === 'tie').map(({by}) => by), ['link'])
  assert.equal(review, 0)
})

test('jobs and places are compared across pages, except the ones kept apart', () => {
  const at = (job, place) => `<b itemprop="worksFor">${job}</b><i itemprop="homeLocation">${place}</i>`
  const clash = pages => report(pages).findings.filter(({kind}) => kind === 'mismatch').map(({by}) => by)
  assert.deepEqual(clash({'a.example': [at('@TernBakery', 'Porto'), {}], 'b.example': [at('Ternbakery', 'Porto, Portugal'), {}]}), [])
  assert.deepEqual(clash({'a.example': [at('Tern', 'Porto'), {}], 'b.example': [at('Mill', 'Lisbon'), {}]}), ['employer', 'location'])
  assert.deepEqual(clash({'a.example': [at('Tern', 'Porto'), {}], 'b.example': [at('Mill', 'Lisbon'), {apart: true}]}), [])
})

test('no report contains the details it found', () => {
  const secrets = ['mara.finch@mail.example', '202-555-0142', '2025550142', '14 Quay Lane', 'Quay', '1990', 'Harbour Row', 'Harbour', 'Port Ellery', 'G-ABCDEFGH12']
  const html = `<p>mara.finch@mail.example +1 202-555-0142, 14 Quay Lane. Born on 9 May 1990. Harbour Row.
    <i itemprop="homeLocation">Port Ellery</i><script>"G-ABCDEFGH12"</script>`
  const first = report({'a.example': [html, {}], 'b.example': [html, {apart: true, private: ['Port Ellery']}]}, {private: ['Harbour Row']})
  const empty = report({'a.example': ['', {}], 'b.example': ['', {apart: true}]})
  const outputs = [JSON.stringify(first), render(first), JSON.stringify(compare(empty, first)), renderChanges(compare(empty, first))]
  for (const output of outputs) for (const secret of secrets) assert.ok(!output.toLowerCase().includes(secret.toLowerCase()), secret + ' in ' + output)
  assert.deepEqual([mask('phone', '12025550142'), mask('email', 'me@x.example'), mask('private', '202 555 0142')], ['••••42', 'm•••@x.example', '••••42'])
})

test('accepted details stay in the report without asking for a review', () => {
  const {findings, review} = report({'a.example': ['<p>me@mail.example +1 202-555-0142', {accept: ['email']}]})
  assert.deepEqual(findings.map(({kind, review}) => [kind, review]), [['email', false], ['phone', true]])
  assert.equal(review, 1)
})

test('comparing separates new, gone and unknown', () => {
  const html = '<p>me@mail.example'
  const full = report({'a.example': [html, {}], 'b.example': ['', {}]})
  const none = report({'a.example': ['', {}], 'b.example': ['', {}]})
  const count = ({added, gone, unknown}) => [added.length, gone.length, unknown.length]
  assert.deepEqual(count(compare(full, full)), [0, 0, 0])
  assert.deepEqual(count(compare(none, full)), [1, 0, 0])
  assert.deepEqual(count(compare(full, none)), [0, 1, 0])
  for (const status of ['not read', 'partly read']) {
    const failed = report({'a.example': [html, {}], 'b.example': ['', {}]}, {}, {'a.example': status === 'not read' && status})
    if (status === 'partly read') Object.assign(failed.pages[0], {status}, failed.findings.splice(0))
    assert.deepEqual(count(compare(full, failed)), [0, 0, 1], status)
    assert.equal(compare(failed, full).added[0].first_read, true)
  }
  assert.deepEqual(count(compare(full, report({'b.example': ['', {}]}))), [0, 0, 1], 'a page that left the list')
  assert.throws(() => compare(full, report({'a.example': [html, {}]}, {key: 'another key for another list'})), /different lists/)
  assert.throws(() => compare(full, {}), /two reports/)
})

test('one disagreement keeps its identity while a page is unreadable', () => {
  const job = name => [`<b itemprop="worksFor">${name}</b>`, {}]
  const pages = {'a.example': job('Tern'), 'b.example': job('Mill'), 'c.example': job('Quay')}
  const {added, gone} = compare(report(pages), report(pages, {}, {'c.example': 'not read'}))
  assert.deepEqual([added, gone], [[], []])
})

test('lists need your confirmation and only hold web pages', () => {
  assert.throws(() => create(['https://a.example'], false), /--mine/)
  const list = create(['https://a.example', 'https://b.example/you'], true)
  assert.notEqual(list.key, create(['https://a.example'], true).key)
  const refuse = (change, pattern) => assert.throws(() => validate({...structuredClone(list), ...change}), pattern)
  refuse({mine: 'yes'}, /"mine": true/)
  refuse({key: ''}, /key/)
  refuse({profiles: []}, /1 to 20/)
  refuse({profiles: Array.from({length: 21}, (_, i) => ({url: 'https://' + i + '.example'}))}, /1 to 20/)
  refuse({private: ['ab']}, /private/)
  for (const url of ['you.example', 'file:///etc/passwd', 'ftp://a.example', 'https://user:pass@a.example']) refuse({profiles: [{url}]}, /Page 1 needs/)
  refuse({profiles: [{url: 'https://a.example'}, {url: 'http://www.a.example/#top'}]}, /twice/)
  refuse({profiles: [{url: 'https://a.example', apert: true}]}, /unknown field: apert/)
  refuse({profiles: [{url: 'https://a.example', apart: 'yes'}]}, /true or false/)
  refuse({profiles: [{url: 'https://a.example', accept: ['tie']}]}, /accept/)
  refuse({profiles: [{url: 'https://a.example/you', commits: true}]}, /GitHub profile/)
  refuse({profiles: [{url: 'https://github.com/you/repo/tree', commits: true}]}, /GitHub profile/)
})

test('usernames come from profile addresses only', () => {
  const names = ['https://a.example/@You', 'https://a.example/in/you-2/', 'https://a.example/', 'https://a.example/about.html', 'https://a.example/2026/12/25/post'].map(handle)
  assert.deepEqual(names, ['you', 'you-2', undefined, undefined, undefined])
})
