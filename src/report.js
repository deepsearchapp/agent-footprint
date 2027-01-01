import { createHmac } from 'node:crypto'
import { fingerprints, find, gravatars, plain, says, trackers, words } from './find.js'
import { address, check, handle, validate } from './list.js'
import { same } from './phone.js'
import { read } from './read.js'

const contact = ['email', 'phone', 'address', 'birthday', 'private']
const initials = text => text.replace(/[\p{L}\p{M}\d]+/gu, word => [...word][0] + '•••')

export function mask(kind, value) {
  if (kind === 'phone' || kind === 'private' && !/\p{L}/u.test(value)) return '••••' + value.replace(/\D/g, '').slice(-2)
  if (kind === 'email') return value[0] + '•••' + value.slice(value.lastIndexOf('@'))
  if (kind === 'address' || kind === 'private') return value.includes('@') ? mask('email', value) : initials(value)
  if (kind === 'tracker') return value.replace(/[A-Z\d]+$/, id => '••••' + id.slice(-3))
  return value
}

// Two pages on one service share that service's own IDs and email addresses, which says nothing about their owners.
// Free hosts give every customer a subdomain and add no IDs of their own.
function service(host) {
  const parts = host.split('.')
  if (/\.(github\.io|gitlab\.io|netlify\.app|vercel\.app|pages\.dev)$/.test(host)) return host
  return parts.slice(parts.at(-1).length === 2 && parts.at(-2)?.length <= 3 ? -3 : -2).join('.')
}

const mailbox = /[\w.%+-]{1,64}@[\w.-]{1,255}/g

function mentions(page, {name}) {
  const target = name.toLowerCase()
  const under = url => {
    const found = address(url)?.name.toLowerCase()
    return found === target || found?.startsWith(target + '/') || found?.startsWith(target + '?')
  }
  if (page.links.some(({url, seen}) => seen && under(url))) return {where: 'link', seen: true}
  const spot = text => {
    text = text.toLowerCase().replaceAll('twitter.com/', 'x.com/')
    for (let at = text.indexOf(target); at >= 0; at = text.indexOf(target, at + 1)) {
      if (/^$|[^\w-]/.test(text[at - 1] ?? '') && !/^[\w-]|^\.\w/.test(text.slice(at + target.length))) return true
    }
    return false
  }
  // "you@site.example" is an address, not a link to site.example.
  const text = page.text.replace(mailbox, ' ')
  if (spot(text)) return {where: 'text', seen: true}
  if (page.links.some(({url}) => under(url)) || spot(page.source.replace(mailbox, ' '))) return {where: 'page source', seen: false}
}

// A first name alone says little. Chinese, Japanese and Korean write a full name without a space.
const full = name => /\S \S/.test(name) || [...name].length > 2 && /[\p{scx=Hani}\p{scx=Hang}]/u.test(name)

function tie(a, b) {
  const ties = []
  const add = (by, value, where, seen, text) => ties.push({by, value, where, seen, text})
  const elsewhere = service(a.host) !== service(b.host)
  const personal = email => elsewhere || service(email.split('@')[1]) !== service(a.host)
  for (const [from, to] of [[a, b], [b, a]]) {
    const link = mentions(from, to)
    if (link) add('link', from.name + ' → ' + to.name, link.where, link.seen)
  }
  for (const [from, to] of [[a, b], [b, a]]) {
    for (const {kind, key, value} of to.facts) {
      if (kind !== 'name' || !full(value) || ties.some(({by, value: known}) => by === 'name' && plain(known) === key)) continue
      const wanted = words(value)
      const commit = from.people?.find(({name}) => says(words(name), wanted))
      if (says(from.textWords ??= words(from.text), wanted)) add('name', value, 'text', true)
      else if (says(from.sourceWords ??= words(from.source), wanted)) add('name', value, 'page source', false)
      else if (commit) add('name', value, 'commits in ' + commit.repo, false)
    }
  }
  const [user, other] = [a, b].map(page => handle(page.url))
  if (user && user === other) add('username', user, 'page address', true)
  else for (const [{people = []}, wanted] of [[a, other], [b, user]]) {
    const commit = people.find(({name, login}) => [name, login].some(known => known.toLowerCase() === wanted))
    if (commit) add('username', wanted, 'commits in ' + commit.repo, false)
  }
  for (const {kind, key, seen, where, other: theirs} of a.facts) {
    const match = kind === 'phone' ? same : (x, y) => x === y
    const twin = ['email', 'phone'].includes(kind) && b.facts.find(fact => fact.kind === kind && match(fact.key, key) && !(theirs && fact.other))
    // On one service, its own address or one that is only in the code of both pages says nothing about their owners.
    if (!twin || kind === 'email' && (!personal(key) || !elsewhere && [where, twin.where].every(place => place === 'page source'))) continue
    // If neither is on screen, say where it is on the page that should be separate.
    add(kind, key, seen || !twin.seen && !a.apart ? twin.where : where, seen && twin.seen)
  }
  for (const [from, to] of [[a, b], [b, a]]) {
    const site = elsewhere && !new URL(to.url).pathname.replace(/\/+$/, '')
    const mail = site && from.facts.find(({kind, key}) => kind === 'email' && key.endsWith('@' + to.host))
    if (mail && !ties.some(({by, value}) => by === 'email' && value === mail.key)) add('email', mail.key, mail.where, mail.seen)
    const pictures = gravatars(from)
    const source = to.facts.find(({kind, key, other}) => kind === 'email' && !other && personal(key) && fingerprints(key).some(hash => pictures.has(hash)))
    if (source) add('picture', 'a Gravatar picture made from the same email', 'page source', false,
      'the Gravatar picture on ' + from.name + ' is made from ' + mask('email', source.key) + ' on ' + to.name)
  }
  if (elsewhere) {
    const [ids, others] = [trackers(a), trackers(b)]
    for (const id of ids) if (others.has(id)) add('tracker', id, 'page source', false)
  }
  return ties
}

const agree = (kind, a, b) => {
  const [x, y] = [a, b].map(words)
  const [near, far] = [a, b].map(value => words(value.split(',')[0]))
  return says(x, y) || says(y, x) || kind === 'location' && near === far
}

export function examine(list, pages, now = new Date()) {
  const id = (...parts) => createHmac('sha256', list.key).update(JSON.stringify(parts)).digest('hex').slice(0, 12)
  const secrets = [...list.private ?? [], ...list.profiles.flatMap(profile => profile.private ?? [])].map(words).filter(Boolean)
  const show = (kind, value) => contact.includes(kind) || kind === 'tracker' ? mask(kind, value)
    : secrets.some(secret => words(value).includes(secret)) ? initials(value) : value
  const findings = []

  const all = pages.map((page, i) => ({...page, ...list.profiles[i], host: address(page.url).host,
    facts: page.status === 'not read' ? [] : find(page, [...list.private ?? [], ...list.profiles[i].private ?? []])}))
  const readable = all.filter(page => page.status !== 'not read')

  for (const page of all) {
    for (const {kind, key, value, where, seen, other} of page.facts) {
      if (!other) findings.push({id: id(kind, key, page.name), kind, pages: [page.name], value: show(kind, value), where, hidden: !seen,
        review: contact.includes(kind) && !page.accept?.includes(kind)})
    }
  }
  readable.forEach((a, i) => readable.slice(i + 1).forEach(b => {
    const apart = Boolean(a.apart || b.apart)
    for (const {by, value, where, seen, text} of tie(a, b)) {
      if (!apart && by !== 'link') continue
      findings.push({id: id('tie', by, value, a.name, b.name), kind: 'tie', by, pages: a.apart ? [a.name, b.name] : [b.name, a.name],
        value: text ?? show(by, value), where, hidden: !seen, review: apart})
    }
  }))
  for (const kind of ['employer', 'location']) {
    const said = readable.filter(page => !page.apart)
      .map(page => ({page: page.name, values: page.facts.filter(fact => fact.kind === kind).map(fact => fact.value)}))
      .filter(({values}) => values.length)
    const clash = said.some((a, i) => said.slice(i + 1).some(b => !a.values.some(x => b.values.some(y => agree(kind, x, y)))))
    if (!clash) continue
    findings.push({id: id('mismatch', kind), kind: 'mismatch', by: kind, pages: said.map(({page}) => page),
      value: said.map(({page, values}) => page + ': ' + values.map(value => show(kind, value)).join(' / ')).join(' · '), where: 'several pages', hidden: false, review: true})
  }
  return {
    version: 1, tool: 'agent-footprint', list: id('list'), checked: now.toISOString(),
    review: findings.filter(finding => finding.review).length,
    pages: all.map(({name, url, status, reason, saved, apart}) => ({name, url, status, ...reason && {reason}, saved, apart: Boolean(apart)})),
    findings
  }
}

export async function audit(list, folder, progress = () => {}) {
  validate(list)
  // Different sites are read at the same time, pages on one site one after another.
  const queues = new Map()
  const pages = list.profiles.map(profile => {
    const {host, name} = address(profile.url)
    const page = Promise.resolve(queues.get(host)).then(() => { progress(name); return read(profile, folder) })
    queues.set(host, page)
    return page
  })
  return examine(list, await Promise.all(pages))
}

export function compare(before, after) {
  for (const report of [before, after]) {
    check(report?.version === 1 && report.tool === 'agent-footprint' && Array.isArray(report.findings) && Array.isArray(report.pages),
      'Compare two reports saved with agent-footprint check --json')
  }
  check(before.list === after.list, 'These reports come from different lists, so their findings can’t be matched')
  const has = (report, id) => report.findings.some(finding => finding.id === id)
  const status = (report, name) => report.pages.find(page => page.name === name)?.status ?? 'not in the list'
  const missing = before.findings.filter(finding => finding.review && !has(after, finding.id))
  // A page that wasn't fully read can't show that something is gone.
  const known = finding => finding.pages.every(name => status(after, name) === 'read')
  return {
    version: 1, from: before.checked, to: after.checked,
    added: after.findings.filter(finding => finding.review && !before.findings.some(old => old.id === finding.id && old.review))
      .map(finding => ({...finding, first_read: finding.pages.some(name => status(before, name) !== 'read')})),
    gone: missing.filter(known),
    unknown: missing.filter(finding => !known(finding)),
    unread: after.pages.filter(page => page.status !== 'read').map(({name, status, reason}) => ({name, status, reason}))
  }
}
