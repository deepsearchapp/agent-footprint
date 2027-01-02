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

test('phone numbers are found the way people write them in different countries', () => {
  const written = {
    'Madrid 91 000 01 42': '910000142', 'Jean 06 39 98 01 42': '0639980142', 'Estética: 639 98 01 42 | Info': '639980142',
    'Cep 0532 000 01 42': '05320000142', 'Ring 08-465 004 42 vardagar 8-17': '0846500442', 'Büro 030 / 23125-042': '03023125042', 'T. 020 7946 0958': '02079460958',
    '(11) 0000-0142 das 8h às 18h': '1100000142', '8 (495) 000-01-42': '84950000142', '(8172) 00-01-42, редакция': '8172000142', '0044 (0)20 7946 0958': '00440' + '2079460958',
    'TEL03-0000-0142': '0300000142', 'ＴＥＬ：０３（００００）０１４２': '0300000142', '联系人：李先生 138 0013 8000': '13800138000', 'تلفن: ۰۲۱-۰۰۰۰۰۱۴۲': '02100000142',
    '\n639 980 142\n': '639980142', 'Fax 069 90009 042': '06990009042'
  }
  for (const [text, number] of Object.entries(written)) assert.deepEqual(keys('<p>' + text, 'phone'), [number], text)
  assert.deepEqual(keys('<p>202-555-0142 202-555-0143 <p>020 7946 0958/020 7946 0959 <p>8 (495) 000-01-42 8 (495) 000-01-43', 'phone').length, 6, 'two numbers side by side')
  assert.deepEqual(keys('<b>Tel.</b><span>020</span><b>7946 0958</b>', 'phone'), ['02079460958'], 'split over elements')
  assert.deepEqual(keys('<a href="tel:+12025550142,+12025550143">Call</a>', 'phone'), ['12025550142', '12025550143'], 'two numbers in one link')
  assert.deepEqual(keys('<p>00 49 30 1234 5678 901 <p>020 7946 0958', 'phone'), ['02079460958'], 'a number that is too long')
})

test('one phone number in several forms counts once', () => {
  assert.deepEqual(keys('<p>020 7946 0958 <a href="tel:+442079460958">Call</a> +44 (0)20 7946 0958 <!-- 0044 20 7946 0958 -->', 'phone'), ['02079460958'])
  assert.deepEqual(keys('<p>8 (495) 000-01-42, +7 495 000-01-42, (495) 000-01-42', 'phone'), ['84950000142'])
  assert.deepEqual(keys('<p>020 7946 0958, 0161 946 0958, +49 30 7946 0958', 'phone').length, 3)
})

test('dates, prices, tables and IDs are not phone numbers', () => {
  const others = ['24.12.2026', '24-12-26', '1998-2026', '03.1991 - 09.1992', 'Mo-Fr 9.00-18.00', 'Open 08:00 - 18:30, 10 30 14 45', '1 234 567,89', '0100 0010 0011 0100',
    'DE89 3704 0044 0532 0130 00', 'BE71 0961 2345 6769', 'P. IVA 02000000142', 'Umsatzsteuernummer 02000000142', 'CEP 04000-142', 'CEP: 04000142', 'QQ: 1000001422', '01 02 03 04 05\n06 07 08 09 10',
    'ISBN 978-0-306-40615-7', 'page-153/23097', 'Л035-01234-42/00200142', '10 20 30 40 50 60', '4111 1111 1111 1111', '2025550142', '123-45-6789', 'CA 92121-3707', 'phone 1.0.0, phone 14, call 911']
  for (const text of others) assert.deepEqual(keys('<p>' + text, 'phone'), [], text)
})

test('ordinary numbers, files and handles are not contact details', () => {
  const html = `<p>Order 2025550142, 2026-12-25, version 1.202.555, 10.0.0.1, 1 in 5 Way, logo@2x.png, react@19.0.0, @you@social.example</p>
    <img src="/a/b@3x.webp"><script>dsn = "https://abc@o1.ingest.sentry.io/2"</script>`
  assert.deepEqual(see(html), [])
  assert.deepEqual(see('<meta property="profile:username" content="You@social.example">', [], 'social.example/@you'), [])
})

test('an email is found when Cloudflare hides it or elements split it', () => {
  const code = text => Buffer.from([42, ...Buffer.from(text).map(byte => byte ^ 42)]).toString('hex')
  assert.deepEqual(see(`<p>Write <a href="/cdn-cgi/l/email-protection" data-cfemail="${code('me@you.example')}">[email&#160;protected]</a>`), [['email', 'me@you.example', 'text', true]])
  assert.deepEqual(see(`<a href="/cdn-cgi/l/email-protection#${code('hi@you.example?subject=x')}">Write</a>`), [['email', 'hi@you.example', 'link', true]])
  assert.deepEqual(see('<a data-cfemail="2a">x</a><a data-cfemail="zz">y</a><a href="/cdn-cgi/l/email-protection#">z</a>'), [])
  assert.deepEqual(keys('<span>Mail</span><b>me@you.example</b><i>Instagram</i>', 'email'), ['me@you.example'])
  assert.deepEqual(keys('<p>me@<b>you</b>.example and h&shy;i@you&#8203;.example', 'email'), ['me@you.example', 'hi@you.example'])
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

test('data behind a page is not called hidden if the page shows it', () => {
  const person = {'@type': 'Person', name: 'Mara Finch', birthDate: '1990-05-09', worksFor: {name: 'Tern Bakery Ltd.'},
    homeLocation: {address: {addressLocality: 'Port Ellery', addressCountry: 'GB'}}, streetAddress: 'Hauptstraße 5'}
  const html = `<meta name="author" content="Mara Finch"><script type="application/ld+json">${JSON.stringify(person)}</script>`
  const spots = text => see(html + text).map(([kind, , where, seen]) => [kind, where, seen]).sort()
  const shown = spots('<p>MARA FINCH, *1990/05/09 <p>I bake at Tern Bakery, Ltd in Port <b>Ellery</b>. HAUPTSTRASSE 5')
  assert.deepEqual(shown, ['address', 'birthday', 'employer', 'location', 'name'].map(kind => [kind, 'text', true]))
  const hidden = spots('<p>Tamara Finchley, Ternbakery Ltd, Port Ellerytown, 1990, Hauptstraße 55')
  assert.deepEqual(hidden.map(([kind, , seen]) => [kind, seen]), ['address', 'birthday', 'employer', 'location', 'name'].map(kind => [kind, false]))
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

test('private words match accented letters in any code and numbers with or without a country code', () => {
  const spot = (html, word) => see(html, [word]).find(([kind]) => kind === 'private')?.[2]
  assert.equal(spot('<p>Jos&eacute; M&uuml;ller', 'José Müller'), 'text')
  assert.equal(spot('<p>&#304;zmir, &Ccedil;e&scedil;me', 'çeşme'), 'text')
  assert.equal(spot('<p>Call +44 (0)20 7946 0958', '020 7946 0958'), 'text')
  assert.equal(spot('<a href="tel:02079460958">Call</a>', '+44 20 7946 0958'), 'link')
  assert.equal(spot('<p>Call 0161 946 0958', '+44 20 7946 0958'), undefined)
})

test('private words are found however they are spelled and in any script', () => {
  const spot = (text, word) => see('<p>' + text, [word]).find(([kind]) => kind === 'private')?.[2]
  for (const [text, word] of [
    ['Sean O’Brien, 14 King’s Road', "O'Brien"], ['Sean O’Brien, 14 King’s Road', "14 King's Road"], ['Jean\u2011Pierre', 'Jean-Pierre'],
    ['KADIKÖY, İSTANBUL', 'Kadıköy'], ['Kadikoy, Istanbul', 'İstanbul'], ['HAUPTSTRASSE 5', 'Hauptstraße 5'],
    ['東京都渋谷区に住んでいます', '渋谷区'], ['佐藤です', '佐藤'], ['我叫王小明，住在杭州', '王小明'], ['저는 김철수입니다', '김철수'], ['ผมชื่อสมชายครับ', 'สมชาย'],
    ['Ternのパン', 'Tern'], ['QQ号123456789欢迎', '123456789'], ['גדלתי בתל אביב', 'תל אביב'], ['أعيش بالقاهرة', 'القاهرة'], ['see you ^_^ bye', '^_^']
  ]) assert.equal(spot(text, word), 'text', word)
  for (const [text, word] of [['ありがとうございます', 'かとう'], ['저는 김철순입니다', '김철수'], ['Kadıköylü', 'Kadıköy'], ['מתל אביבי', 'תל אביב'], ['see you', '^_^']]) {
    assert.equal(spot(text, word), undefined, word + ' is not in ' + text)
  }
})

test('broken markup is read to the end', () => {
  const page = parse('<title>A &amp; B</title><p title="1 > 0">One<br>two <b>bold</b>er 3 < 4 <svg><title>icon</title><text>no</text></svg>after<script>let a = "<p>no</p>"</script><p>end', 'https://you.example/')
  assert.equal(page.title, 'A & B')
  assert.equal(page.text, 'One\ntwo bolder 3 < 4\nafter\nend')
  const drawing = parse('<svg><title/><path d="M0 0"/></svg><title>Ana</title><p>ana@you.example', 'https://you.example/')
  assert.deepEqual([drawing.title, drawing.text], ['Ana', 'ana@you.example'])
  for (const html of ['<', '<!--', '<a href="', '<script>', '</', '<p', '&#x110000;', '<!', '']) assert.doesNotThrow(() => parse(html, 'https://you.example/'))
})

test('a large hostile page does not hang the check', () => {
  const start = performance.now()
  for (const part of ['a', '<a b="', '<!--', 'a@', 'a [at] ', '1 ', '+1', '<b>', '<svg>', '<b itemprop=name>', '<b itemscope>', '1 A ', 'born on ', 'a.', '<script>', '\\u0040']) see(part.repeat(300_000 / part.length), ['private words'])
  assert.ok(performance.now() - start < 5_000)
})

test('a page full of digits does not hang the check', () => {
  const start = performance.now()
  for (const part of ['8 (', ') 1', ' -1', '1234567/', 'tel 1 ', '01 02 ', '<b>1', '<b>a@', '联系 1', '٠']) see(part.repeat(300_000 / part.length), ['202 555 0142'])
  assert.ok(performance.now() - start < 5_000)
})
