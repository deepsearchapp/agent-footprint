import test from 'node:test'
import assert from 'node:assert/strict'
import { find } from '../src/find.js'
import { parse } from '../src/page.js'

const see = (html, privates = [], name = 'you.example') => find({name, commits: [], ...parse(html, 'https://you.example/')}, privates)
  .map(({kind, key, where, seen}) => [kind, key, where, seen])
const keys = (html, kind) => see(html).filter(([found]) => found === kind).map(([, key]) => key)

test('contact details are found however they are written', () => {
  assert.deepEqual(keys('<p>Mail Me@You.example. Or sam [at] you [dot] example, or kim (at) you.example', 'email'),
    ['me@you.example', 'sam@you.example', 'kim@you.example'])
  assert.deepEqual(keys('<a href="mailto:hi%40you.example?subject=x">Write</a> h&#105;2&commat;you.example', 'email'), ['hi2@you.example', 'hi@you.example'])
  assert.deepEqual(keys('<a href="tel:+1-202-555-0142">Call</a> <p>(202) 555-0143, 202.555.0144, +44 20 7946 0958', 'phone').sort(),
    ['12025550142', '2025550143', '2025550144', '442079460958'])
  assert.deepEqual(keys('<p>Visit 14 Harbour View Road today', 'address'), ['14 harbour view road'])
})

test('ordinary numbers, files and handles are not contact details', () => {
  const html = `<p>Order 2025550142, 2026-12-25, version 1.202.555, 10.0.0.1, 1 in 5 Way, logo@2x.png, react@19.0.0, @you@social.example</p>
    <img src="/a/b@3x.webp"><script>dsn = "https://abc@o1.ingest.sentry.io/2"</script>`
  assert.deepEqual(see(html), [])
  assert.deepEqual(see('<meta property="profile:username" content="You@social.example">', [], 'social.example/@you'), [])
})

test('form placeholders and error-reporting keys are not addresses', () => {
  assert.deepEqual(see('<input type="email" placeholder="you@example.com"><script>dsn = "https://abc123@errors.vendor.example/4"</script>'), [])
  assert.deepEqual(keys('<!-- me@you.example https://you.example/@me hi@you.example -->', 'email'), ['me@you.example', 'hi@you.example'])
})

test('a commit shows your name and email, and private words in any commit', () => {
  const people = [{name: 'Mara Finch', email: 'me@mail.example', login: 'you', own: true, repo: 'bread'}, {name: 'Sam Reed', email: 'sam@mail.example', login: '', own: false, repo: 'mill'}]
  const page = {name: 'github.com/you', commits: [{email: 'me@mail.example', repo: 'bread'}], people, ...parse('', 'https://github.com/you')}
  assert.deepEqual(find(page, ['sam reed', 'Harbour Row']).filter(({other}) => !other).map(({kind, key, where}) => [kind, key, where]),
    [['email', 'me@mail.example', 'commits in bread'], ['name', 'mara finch', 'commits in bread'], ['private', 'sam reed', 'commits in mill']])
})

test('birthdays are described and never kept as a value to show', () => {
  const said = html => find({name: 'x', commits: [], ...parse(html, 'https://you.example/')}, []).map(({value}) => value)
  assert.deepEqual(said('<p>Born on 9 May 1990.'), ['full date'])
  assert.deepEqual(said('<p>Birthday: May 9th, cake welcome'), ['day and month'])
  assert.deepEqual(said('<p>born in 1990'), ['year'])
  assert.deepEqual(said('<p>Born to run. Born in Porto.'), [])
  assert.deepEqual(said('<script type="application/ld+json">{"@type":"Person","birthDate":"1990-05-09"}</script>'), ['full date'])
})

test('hidden data is told apart from what a visitor sees', () => {
  const person = {'@type': 'Person', name: 'Mara Finch', telephone: '+1 202-555-0142', worksFor: [{name: 'Tern Bakery'}],
    address: {addressLocality: 'Port Ellery', streetAddress: '14 Quay Lane'}}
  assert.deepEqual(see(`<!-- old: left@you.example --><script type="application/ld+json">${JSON.stringify(person)}</script>
    <script>state = {"mail":"state\\u0040you.example"}</script><p>Hello`), [
    ['phone', '12025550142', 'structured data', false], ['name', 'mara finch', 'structured data', false],
    ['employer', 'tern bakery', 'structured data', false], ['location', 'port ellery', 'structured data', false],
    ['address', '14 quay lane', 'structured data', false],
    ['email', 'left@you.example', 'page source', false], ['email', 'state@you.example', 'page source', false]])
})

test('names, jobs and places of other people are left out', () => {
  assert.deepEqual(see(`<script type="application/ld+json">${JSON.stringify({'@graph': [
    {'@type': 'ProfilePage', mainEntity: {'@type': 'Person', name: 'Mara Finch'}},
    {'@type': 'Article', author: {'@type': 'Person', name: 'Someone Else'}}]})}</script>`).map(([, key]) => key), ['mara finch'])
  assert.deepEqual(see(`<div itemscope itemtype="https://schema.org/Product"><b itemprop="name">Rye loaf</b></div>
    <div itemscope itemtype="https://schema.org/Person"><b itemprop="name">Mara <i>Finch</i></b></div>`).map(([, key]) => key), ['mara finch'])
})

test('private words match whole words, in any case, accent or number format', () => {
  const spot = (html, word) => see(html, [word]).find(([kind]) => kind === 'private')?.[2]
  assert.equal(spot('<p>I live on HARBOUR  row', 'Harbour Row'), 'text')
  assert.equal(spot('<p>José was here', 'jose'), 'text')
  assert.equal(spot('<!-- Harbour Row -->', 'Harbour Row'), 'page source')
  assert.equal(spot('<p>Annabel', 'Anna'), undefined)
  assert.equal(spot('<p>Call (202) 555-0142', '202 555 0142'), 'text')
  assert.equal(spot('<p>Order 92025550142', '202 555 0142'), undefined)
})

test('broken markup is read to the end', () => {
  const page = parse('<title>A &amp; B</title><p title="1 > 0">One<br>two <b>bold</b>er 3 < 4 <svg><title>icon</title><text>no</text></svg>after<script>let a = "<p>no</p>"</script><p>end', 'https://you.example/')
  assert.equal(page.title, 'A & B')
  assert.equal(page.text, 'One\ntwo bolder 3 < 4\nafter\nend')
  for (const html of ['<', '<!--', '<a href="', '<script>', '</', '<p', '&#x110000;', '<!', '']) assert.doesNotThrow(() => parse(html, 'https://you.example/'))
})

test('a large hostile page does not hang the check', () => {
  const start = performance.now()
  for (const part of ['a', '<a b="', '<!--', 'a@', 'a [at] ', '1 ', '+1', '<b>', '<svg>', '<b itemprop=name>', '<b itemscope>', '1 A ', 'born on ', 'a.', '<script>', '\\u0040']) see(part.repeat(300_000 / part.length), ['private words'])
  assert.ok(performance.now() - start < 5_000)
})
