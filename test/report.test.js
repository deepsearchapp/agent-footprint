import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { address, create, handle, validate } from '../src/list.js'
import { parse } from '../src/page.js'
import { render, renderChanges } from '../src/render.js'
import { compare, examine, mask } from '../src/report.js'

const filler = '<p>' + 'Some ordinary words about bread. '.repeat(5) + '</p>'
// pages: {address: [html, settings, the people in its commits]}
function report(pages, extra = {}, statuses = {}) {
  const profiles = Object.entries(pages).map(([url, [, settings]]) => ({url: 'https://' + url, ...settings}))
  const list = validate({version: 1, mine: true, key: 'a key used only in tests', private: [], profiles, ...extra})
  return examine(list, Object.entries(pages).map(([url, [html, , people = []]]) => ({name: address('https://' + url).name, url: 'https://' + url,
    status: 'read', saved: true, commits: people.filter(({own}) => own), people, ...statuses[url] ? {status: statuses[url], reason: 'Test'} : parse(html + filler, 'https://' + url)})))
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

test('one phone number ties two pages with and without its country code', () => {
  assert.deepEqual(ties('<p>+44 20 7946 0958', '<p>Tel. 020 7946 0958'), [['phone', false, true]])
  assert.deepEqual(ties('<a href="tel:02079460958">Call</a>', '<p>+44 (0)20 7946 0958'), [['phone', false, true]])
  assert.deepEqual(ties('<p>+44 20 7946 0958', '<p>Tel. 0161 946 0958'), [])
})

test('a Gravatar made from an email on another page ties the two', () => {
  for (const type of ['md5', 'sha256']) {
    const hash = createHash(type).update('me@mail.example').digest('hex')
    assert.deepEqual(ties('<p>me@mail.example', `<img src="https://secure.gravatar.com/avatar/${hash}?s=80">`), [['picture', true, true]])
  }
})

test('a Gravatar finding says which picture comes from which email', () => {
  const hash = createHash('sha256').update('me@mail.example').digest('hex')
  const pages = [['<p>me@mail.example shop@mail.example', {}], [`<img src="https://secure.gravatar.com/avatar/${hash}?s=80">`, {}]]
  const said = ([first, second]) => report({'real.example/mara': first, 'apart.example/crumbs': second}).findings.find(({by}) => by === 'picture').value
  pages[1][1].apart = true
  assert.equal(said(pages), 'the Gravatar picture on apart.example/crumbs is made from m•••@mail.example on real.example/mara')
  assert.equal(said(pages.reverse()), 'the Gravatar picture on real.example/mara is made from m•••@mail.example on apart.example/crumbs')
})

test('a full name ties two pages in scripts without spaces, too', () => {
  const named = (name, text) => ties(`<b itemprop="name">${name}</b>`, '<p>' + text)
  for (const [name, text] of [['田中太郎', '私は田中太郎です'], ['王小明', '我叫王小明，住在杭州'], ['김철수', '저는 김철수입니다'], ['山田 花子', '山田花子のブログ。山田 花子']]) {
    assert.deepEqual(named(name, text), [['name', false, true]], name)
  }
  assert.deepEqual([named('수지', '수지입니다'), named('김철수', '저는 김철순입니다')], [[], []])
})

test('coincidences are not ties', () => {
  assert.deepEqual(ties('<b itemprop="name">Mara</b>', '<p>Mara went home'), [], 'one word is not a full name')
  assert.deepEqual(ties('<b itemprop="name">Mara Finch</b>', '<p>Tamara Finchley'), [])
  assert.deepEqual(ties('', '<p>https://unreal.example https://real.example.org'), [])
  const shared = '<script>"G-ABCDEFGH12"</script><p>help@service.example'
  assert.deepEqual(ties(shared, shared, ['service.example/one', 'service.example/two']), [], 'both come from the service')
  assert.deepEqual(ties(shared, shared, ['one.github.io', 'two.github.io']).map(([by]) => by), ['email', 'tracker'], 'free hosts add no ID')
})

test('two accounts on one service are tied by what their owner gave away', () => {
  const urls = ['service.example/one', 'service.example/two']
  assert.deepEqual(ties('<p>me@mail.example', '<p>me@mail.example', urls), [['email', false, true]])
  assert.deepEqual(ties('<!-- me@mail.example -->', '<p>me@mail.example', urls), [['email', true, true]])
  assert.deepEqual(ties('<p>+1 202-555-0142', '<p>+1 (202) 555-0142', urls), [['phone', false, true]])
  const hash = createHash('sha256').update('me@mail.example').digest('hex')
  assert.deepEqual(ties('<p>me@mail.example', `<img src="https://gravatar.com/avatar/${hash}">`, urls), [['picture', true, true]])
  assert.deepEqual(ties('<!-- team@vendor.example -->', '<!-- team@vendor.example -->', urls), [], 'the code of every page can hold it')
})

test('a commit made with another identity ties the two accounts', () => {
  const by = (name, email, login) => ({name, email, login, own: false, repo: 'reviews'})
  const found = (main, html, person) => report({[main]: [html, {}], 'github.com/crumbcritic': ['', {apart: true, commits: true}, [person]]})
    .findings.map(({kind, by, pages, where}) => [by ?? kind, pages[0], where])
  const place = ['github.com/crumbcritic', 'commits in reviews']
  const name = '<b itemprop="name">Mara Finch</b>'
  assert.deepEqual(found('github.com/marafinch', '', by('mara', 'x@mail.example', 'MaraFinch')), [['username', ...place]])
  assert.deepEqual(found('social.example/@marafinch', '', by('marafinch', 'x@mail.example', '')), [['username', ...place]])
  assert.deepEqual(found('mara.example', '<p>me@mail.example', by('mara', 'me@mail.example', '')).slice(1), [['email', ...place]])
  assert.deepEqual(found('mara.example', '', by('mara', 'me@mara.example', '')), [['email', ...place]])
  assert.deepEqual(found('mara.example', name, by('Mara Finch', 'x@mail.example', '')).slice(1), [['name', ...place]])
  assert.deepEqual(found('mara.example', name, by('Someone Else', 'someone@else.example', 'someone')), [['name', 'mara.example', 'labelled data']], 'other people stay out')
  const both = [by('Someone Else', 'someone@else.example', 'someone')]
  assert.deepEqual(report({'github.com/marafinch': ['', {commits: true}, both], 'github.com/crumbcritic': ['', {apart: true, commits: true}, both]}).findings, [])
})

test('a hidden tie says where it is on the page kept apart', () => {
  const me = repo => [{name: 'mara', email: 'me@mail.example', login: '', own: true, repo}]
  const where = apart => report({'a.example': ['', {apart: apart === 'a'}, me('a')], 'b.example': ['', {apart: apart === 'b'}, me('b')]})
    .findings.find(({kind}) => kind === 'tie').where
  assert.deepEqual([where('a'), where('b')], ['commits in a', 'commits in b'])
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
  assert.deepEqual(clash({'a.example': [at('O’Neill', '東京'), {}], 'b.example': [at("O'Neill Ltd", '東京都渋谷区'), {}]}), [])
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

test('a private word is masked in every spelling', () => {
  const {findings} = report({'a.example': ['<b itemprop="name">Mara O’Brien</b><i itemprop="homeLocation">KADIKÖY</i>', {}]}, {private: ["O'Brien", 'Kadıköy']})
  assert.deepEqual(findings.map(({kind, value}) => [kind, value]),
    [['name', 'M••• O•••’B•••'], ['location', 'K•••'], ['private', 'O•••\'B•••'], ['private', 'K•••']])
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
  refuse({profiles: [{url: 'https://github.com/you/repo', commits: true}]}, /GitHub profile/)
  assert.ok(validate({...list, profiles: [{url: 'https://github.com/me', commits: true}]}), 'a name can have two letters')
  assert.ok(validate({...list, private: ['東京', '王伟', '서울']}), 'many names have two characters')
  refuse({private: ['東']}, /private/)
})

test('accounts that only differ in the query are different pages', () => {
  const you = 'https://news.ycombinator.com/user?id=you'
  const list = create([you, 'https://news.ycombinator.com/user?id=me2', 'https://scholar.example/citations?user=AbC&hl=en', 'https://scholar.example/citations?hl=en&user=XyZ'], true)
  assert.deepEqual(list.profiles.map(({url}) => address(url).name),
    ['news.ycombinator.com/user?id=you', 'news.ycombinator.com/user?id=me2', 'scholar.example/citations?user=AbC', 'scholar.example/citations?user=XyZ'])
  assert.throws(() => create([you, you + '&utm_source=x#top'], true), /twice/)
  const link = id => ties('', `<a href="https://news.ycombinator.com/user?id=${id}">x</a>`, ['news.ycombinator.com/user?id=you', 'apart.example'])
  assert.deepEqual([link('you'), link('stranger')], [[['link', false, true]], []])
  assert.deepEqual(ties('', '<a href="https://social.example/@you?id=7">x</a>', ['social.example/@you', 'apart.example']), [['link', false, true]])
})

test('usernames come from profile addresses only', () => {
  const names = ['https://a.example/@You', 'https://a.example/in/you-2/', 'https://a.example/', 'https://a.example/about.html', 'https://a.example/2026/12/25/post'].map(handle)
  assert.deepEqual(names, ['you', 'you-2', undefined, undefined, undefined])
})

test('a username is read from the part of the address that names the account', () => {
  const names = {
    'https://news.ycombinator.com/user?id=You': 'you', 'https://medium.example/@you/my-first-loaf-1a2b': 'you', 'https://video.example/@you/videos': 'you',
    'https://blog.example/author/you': 'you', 'https://people.example/~you/index.html': 'you', 'https://social.example/@about': 'about',
    'https://a.example/about': undefined, 'https://a.example/en/contact/': undefined, 'https://a.example/blog/my-first-loaf': undefined,
    'https://a.example/2026/my-first-loaf': undefined, 'https://scholar.example/citations?user=AbCdEf': undefined
  }
  for (const [url, name] of Object.entries(names)) assert.equal(handle(url), name, url)
  assert.deepEqual(ties('', '', ['real.example/about', 'apart.example/about']), [])
})
