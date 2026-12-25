import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { read } from '../src/read.js'

const words = '<p>you bake bread and write about it on this page, which has enough ordinary words to count as a real one.</p>'
const html = {'content-type': 'text/html; charset=utf-8'}
const routes = {
  '/you': [200, html, words], '/moved': [301, {location: '/you'}], '/loop': [302, {location: '/loop'}],
  '/away': [302, {location: 'https://other.example/you'}], '/file': [302, {location: 'file:///etc/passwd'}],
  '/private': [302, {location: '/accounts/login/?next=/private'}],
  '/blocked': [403, html, words], '/empty': [200, html, '<div id="root"></div>'], '/walled': [200, html, words.replace('you ', 'they ')],
  '/image': [200, {'content-type': 'image/png'}, 'x'], '/latin': [200, {'content-type': 'text/html; charset=iso-8859-1'}, Buffer.from('latin caf\xe9 ' + words, 'latin1')],
  '/huge': [200, html, 'x'.repeat(10 * 1024 * 1024 + 1)]
}

test('pages', async t => {
  const asked = []
  const server = createServer((request, response) => {
    asked.push([request.method, request.url, request.headers])
    const [status, headers, body = ''] = routes[request.url]
    response.writeHead(status, headers).end(body)
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  t.after(() => { server.closeAllConnections(); server.close() })
  const base = 'http://127.0.0.1:' + server.address().port
  const get = path => read({url: base + path}, '.')

  await t.test('a page is requested once, without cookies or a login', async () => {
    assert.equal((await get('/you')).status, 'read')
    assert.equal(asked.length, 1)
    const [method, , headers] = asked[0]
    assert.deepEqual([method, headers.cookie, headers.authorization, headers.referer], ['GET', undefined, undefined, undefined])
  })
  await t.test('redirects stay on the site', async () => {
    assert.equal((await get('/moved')).text, (await get('/you')).text)
    const reason = async path => { const page = await get(path); assert.equal(page.status, 'not read'); return page.reason }
    assert.match(await reason('/away'), /redirects to other\.example/)
    assert.match(await reason('/file'), /isn’t a web page/)
    assert.match(await reason('/loop'), /too many times/)
    assert.match(await reason('/private'), /sign in/)
    assert.match(await reason('/blocked'), /HTTP 403/)
    assert.match(await reason('/image'), /HTML/)
    assert.match(await reason('/huge'), /10 MB/)
    assert.ok(!asked.some(([, path]) => path.startsWith('/accounts')))
  })
  await t.test('pages without the profile are not called read', async () => {
    assert.match((await get('/empty')).reason, /almost no text/)
    assert.match((await get('/walled')).reason, /never mentions “walled”/)
    assert.equal((await get('/empty')).status, 'partly read')
  })
  await t.test('older text encodings are read', async () => assert.match((await get('/latin')).text, /café/))
})

test('an unreachable site is not read', async () => {
  assert.match((await read({url: 'http://127.0.0.1:1/you'}, '.')).reason, /Could not connect/)
})

test('a saved page is read without the network', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-footprint-'))
  t.after(() => rmSync(dir, {recursive: true}))
  t.mock.method(globalThis, 'fetch', () => assert.fail('No request expected'))
  writeFileSync(join(dir, 'saved.html'), words)
  assert.equal((await read({url: 'https://a.example/you', file: 'saved.html'}, dir)).status, 'read')
  assert.match((await read({url: 'https://a.example/you', file: 'none.html'}, dir)).reason, /none\.html/)
})

test('commits are read only on request, and a refusal is reported', async t => {
  const asked = []
  let status = 200
  const commit = email => ({commit: {author: {email}}})
  t.mock.method(globalThis, 'fetch', async url => {
    asked.push(url)
    if (url.startsWith('https://github.com/')) return new Response(words, {headers: html})
    if (status !== 200) return new Response('{}', {status})
    if (url.includes('/users/')) return Response.json([{name: 'fork', fork: true}, {name: 'bread'}, {name: 'new'}])
    return url.includes('/new/') ? new Response('{}', {status: 409}) : Response.json([commit('Home@mail.example'), commit('home@mail.example'), {commit: null}])
  })
  const url = 'https://github.com/you'
  assert.deepEqual((await read({url}, '.')).commits, [])
  assert.deepEqual(asked, [url])
  const page = await read({url, commits: true}, '.')
  assert.deepEqual([page.status, page.commits], ['read', [{email: 'home@mail.example', repo: 'bread'}]])
  assert.ok(!asked.some(address => address.includes('/fork/')))
  status = 403
  const refused = await read({url, commits: true}, '.')
  assert.equal(refused.status, 'partly read')
  assert.match(refused.reason, /Commits weren’t read.*60 requests/)
})
