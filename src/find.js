import { createHash } from 'node:crypto'
import { edge, squash } from './page.js'
import { digits, phones, same } from './phone.js'

const plain = text => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
// In these scripts a name can stand inside a longer run of letters, and marks are part of a letter: か is not が.
export const unspaced = /[\p{scx=Hani}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}\p{scx=Thai}\p{scx=Laoo}\p{scx=Khmr}\p{scx=Mymr}]/u
// "In", "and" and "the" are written onto the next word in Hebrew and Arabic.
const prefix = /(?:^| )(?:[והבלכמש]{1,3}|[وفبكل]{1,2})$/
// Letters and digits only, as if in capitals: O’Brien is O'Brien, Kadıköy is KADIKÖY and Straße is STRASSE.
export const words = text => squash(text).normalize('NFKD').replace(/\p{M}/gu, mark => unspaced.test(mark) ? mark : '').normalize('NFC')
  .toUpperCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
// Whether some words() have others in them, and not only as part of a longer word.
export function says(text, wanted) {
  const parted = (a, b) => [a, b].some(letter => !letter || letter === ' ' || unspaced.test(letter))
  for (let at = wanted ? text.indexOf(wanted) : -1; at >= 0; at = text.indexOf(wanted, at + 1)) {
    if (!parted(wanted.at(-1), text[at + wanted.length])) continue
    if (parted(text[at - 1], wanted[0]) || prefix.test(text.slice(Math.max(0, at - 4), at))) return true
  }
  return false
}
const list = value => value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]

const months = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
// The key in https://key@errors.example/1 is not a mailbox.
const email = /(?<![\w.%+@-]|:\/\/)[a-z\d][\w.%+-]{0,63}@(?:[a-z\d](?:[a-z\d-]{0,62})\.){1,4}[a-z]{2,24}(?![\w@-])/gi
const spelled = /(?<![\w.%+-])([a-z\d][\w.%+-]{0,63}) ?[[({] ?at ?[\])}] ?([a-z\d-]{1,63}(?:(?: ?[[({] ?dot ?[\])}] ?|\.)[a-z\d-]{1,63}){0,3}(?: ?[[({] ?dot ?[\])}] ?|\.)[a-z]{2,24})\b/gi
// The same with edges inside. An edge can split an address, or part it from the next word.
const marked = /(?<![\w.%+@-]|@\u0001|:\/\/)[a-z\d][\w.%+\u0001-]{0,70}@(?:[a-z\d\u0001][a-z\d\u0001-]{0,70}\.){1,4}[a-z\u0001]{2,30}(?![\w@-])/gi
const street = /\b\d{1,5}[a-z]? (?:[A-Z][\p{L}'’]+ ){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Lane|Ln|Drive|Dr|Boulevard|Blvd|Court|Ct|Terrace|Close|Crescent|Way)\b/gu
const birthday = new RegExp(`\\b(?:born(?: on| in)?|birthday(?: is)?|date of birth|b-?day)\\b[ :–—-]{1,3}((?:\\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:${months})|(?:${months}) \\d{1,2}(?:st|nd|rd|th)?)(?:,? (?:19|20)\\d\\d)?|(?:19|20)\\d\\d(?:-\\d\\d-\\d\\d)?|\\d{1,2}[./]\\d{1,2}[./](?:19|20)\\d\\d)\\b`, 'gi')
const proper = "(\\p{Lu}[\\p{L}\\d&'’-]*(?:,? \\p{Lu}[\\p{L}\\d&'’-]*){0,3})"
const place = new RegExp(`\\b(?:[Bb]ased|[Ll]iving|I live) in ${proper}`, 'gu')
const work = new RegExp(`\\b(?:I work|[Ww]orks|[Ww]orking) (?:at|for) @?${proper}`, 'gu')
const tracker = /\b(?:G-[A-Z\d]{8,12}|GTM-[A-Z\d]{5,9}|UA-\d{4,10}-\d{1,3}|ca-pub-\d{10,20})\b/g

const notMail = /\.(png|jpe?g|gif|svg|webp|avif|ico|css|js|mjs|json|html?)$|@(?:[\w-]+\.)*(?:sentry\.io|sentry\.wixpress\.com|noreply\.github\.com|example\.(?:com|net|org))$|^(?:no-?reply|git)@/i
const mail = text => squash(text).toLowerCase().replace(/[.]+$/, '')

function* emails(pieces) {
  for (const [found] of pieces.matchAll(marked)) {
    const parts = found.replace(/\u0001(?=[.%+@-])|(?<=[.%+@-])\u0001/g, '').split(edge)
    const whole = parts.filter(part => part.match(email)?.[0] === part)
    yield* whole.length ? whole : [parts.join('')]
  }
}

// A date is described, never shown.
function born(value) {
  const year = /(19|20)\d\d/.test(value)
  const day = new RegExp(`\\b(?:${months})\\b`, 'i').test(value) || /\d[-./]\d{1,2}([-./]|$)/.test(value)
  return year && day ? 'full date' : year ? 'year' : 'day and month'
}

function placeName(value) {
  if (typeof value === 'string') return squash(value)
  if (!value || typeof value !== 'object') return ''
  if (typeof value.name === 'string') return squash(value.name)
  const {addressLocality: city, addressRegion: region, addressCountry: country} = value.address ?? value
  return [city, region, typeof country === 'object' ? country?.name : country].filter(part => typeof part === 'string').map(squash).join(', ')
}

// Reads schema.org data. Contact details count wherever they are, but names, jobs and places only for a person.
function structured(roots, add) {
  let budget = 20_000
  const profile = roots.flatMap(root => [root, ...list(root?.['@graph'])]).find(node => /ProfilePage/.test(list(node?.['@type']).join()))?.mainEntity
  const walk = (node, key) => {
    if (!node || typeof node !== 'object' || budget-- < 0) return
    if (Array.isArray(node)) return node.forEach(item => walk(item, key))
    const strings = name => list(node[name]).filter(value => typeof value === 'string' || typeof value === 'number').map(String)
    strings('email').forEach(value => add('email', value))
    strings('telephone').forEach(value => add('phone', value))
    strings('streetAddress').forEach(value => add('address', value))
    strings('birthDate').forEach(value => add('birthday', value))
    if (profile ? node === profile : list(node['@type']).includes('Person') || key === 'author') {
      strings('name').forEach(value => add('name', value))
      for (const employer of list(node.worksFor)) add('employer', typeof employer === 'string' ? employer : String(employer?.name ?? ''))
      for (const home of [...list(node.homeLocation), ...list(node.address)]) add('location', placeName(home))
    }
    for (const [name, value] of Object.entries(node)) if (!['comment', 'review'].includes(name)) walk(value, name)
  }
  roots.forEach(root => walk(root))
}

// Everything the page gives away: {kind, key, value, where, seen, other}. The key is the real value. It never leaves this process.
// With "other" it's somebody's email in the commits, which only matters if it's also on another of your pages.
export function find(page, privates) {
  const found = new Map(), numbers = new Map()
  // On Mastodon and similar services you@host is the account's name, not a mailbox.
  const account = page.name.replace(/^([^/]+)\/@?([^/]+)$/, '$2@$1').toLowerCase()
  const put = (kind, key, value, where, seen, other = false) => {
    const id = kind + '\0' + key
    if (key && !found.has(id)) found.set(id, {kind, key, value, where, seen, other})
  }
  // With and without its country code, one number counts once.
  const putPhone = (key, where, seen) => {
    const alike = numbers.get(key.slice(-7)) ?? []
    if (key.length < 7 || key.length > 15 || alike.some(fact => same(fact.key, key))) return
    put('phone', key, key, where, seen)
    if (alike.length < 50) numbers.set(key.slice(-7), [...alike, found.get('phone\0' + key)])
  }
  let shown
  const add = (where, seen, other) => (kind, raw) => {
    const value = squash(String(raw)).slice(0, 200)
    // The data behind a page often repeats what the page shows. The start of a place is its most exact part.
    if (!seen && !['email', 'phone'].includes(kind) && says(shown ??= words(page.text), words(kind === 'location' ? value.split(',')[0] : value))) {
      return text(kind, raw)
    }
    if (kind === 'email') {
      const key = mail(value.replace(/^mailto:/i, ''))
      if (key.match(email)?.[0] === key && !notMail.test(key) && key !== account) put(kind, key, key, where, seen, other)
    } else if (kind === 'phone') {
      // A link or page data can hold several numbers.
      for (const one of digits(value).length > 15 ? phones('tel ' + value) : [value]) putPhone(digits(one), where, seen)
    } else if (kind === 'birthday') put(kind, born(value) + plain(value), born(value), where, seen)
    else if (kind === 'employer') put(kind, plain(value).replace(/^@/, ''), value.replace(/^@/, ''), where, seen)
    else put(kind, plain(value), value, where, seen)
  }

  const text = add('text', true)
  for (const value of emails(page.pieces)) text('email', value)
  for (const value of phones(page.pieces.replaceAll(edge, ' '))) text('phone', value)
  for (const [value] of page.text.matchAll(street)) text('address', value)
  for (const [, user, host] of page.text.matchAll(spelled)) text('email', user + '@' + host.replace(/ ?[[({] ?dot ?[\])}] ?/gi, '.'))
  for (const [kind, pattern] of [['birthday', birthday], ['location', place], ['employer', work]]) {
    for (const [, value] of page.text.matchAll(pattern)) text(kind, value)
  }
  for (const {url} of page.links) {
    const [, scheme, value] = /^(mailto|tel):([^?]*)/i.exec(url) ?? []
    let target = value
    try { target = decodeURIComponent(value ?? '') } catch { /* Use it as written */ }
    if (scheme) add('link', true)(scheme.toLowerCase() === 'tel' ? 'phone' : 'email', target)
  }

  // Everything below is in the page but not in front of a visitor.
  const about = {worksFor: 'employer', homeLocation: 'location', telephone: 'phone', streetAddress: 'address', birthDate: 'birthday'}
  for (const [prop, value] of page.props) {
    add('labelled data', page.text.includes(value))(about[prop] ?? (prop === 'address' ? 'location' : prop), value)
  }
  const description = page.meta.description ?? page.meta['og:description'] ?? ''
  const hidden = add('page description', false)
  for (const [value] of description.matchAll(email)) hidden('email', value)
  for (const value of phones(description)) hidden('phone', value)
  for (const [kind, pattern] of [['birthday', birthday], ['location', place], ['employer', work]]) {
    for (const [, value] of description.matchAll(pattern)) hidden(kind, value)
  }
  if (/^\p{Lu}[\p{L}'’.-]+( [\p{L}'’.-]+){1,3}$/u.test(page.meta.author ?? '')) hidden('name', page.meta.author)
  structured(page.data, add('structured data', false))
  for (const {email: value, repo} of page.commits) add('commits in ' + repo, false)('email', value)
  for (const [value] of page.source.matchAll(email)) add('page source', false)('email', value)
  const people = page.people ?? []
  for (const {name, email: value, own, repo} of people) {
    add('commits in ' + repo, false, true)('email', value)
    if (own && /\S \S/.test(name)) add('commits in ' + repo, false)('name', name)
  }

  // The owner's own words. Long numbers match however they are written.
  const spots = [['text', page.text], ['page title', page.title], ['page description', description], ['page source', page.source],
    ...people.map(({name, email, repo}) => ['commits in ' + repo, name + ' ' + email])].map(([where, text]) => ({where, text}))
  for (const word of privates) {
    const number = digits(word).length >= 7 && !/\p{L}/u.test(word)
    const key = number ? digits(word) : squash(plain(word))
    const spot = spots.find(spot => number ? says(spot.numbers ??= words(spot.text.replace(/(\d)[ ()./\u2010-\u2015-]+(?=\d)/g, '$1')), key)
      : words(word) ? says(spot.words ??= words(spot.text), words(word)) : spot.text.includes(word))
    const phone = number && !spot && numbers.get(key.slice(-7))?.find(fact => same(fact.key, key))
    if (spot) put('private', key, word, spot.where, spot.where === 'text')
    else if (phone) put('private', key, word, phone.where, phone.seen)
  }
  return [...found.values()]
}

export const trackers = page => new Set((page.source.match(tracker) ?? []).map(id => id.replace(/^(UA-\d+)-\d+$/, '$1')))
export const gravatars = page => new Set([...page.source.matchAll(/gravatar\.com\/avatar\/([\da-f]{64}|[\da-f]{32})/gi)].map(([, hash]) => hash.toLowerCase()))
export const fingerprints = value => ['md5', 'sha256'].map(type => createHash(type).update(value).digest('hex'))
export { plain }
