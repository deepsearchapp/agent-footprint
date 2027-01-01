import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { address, check, handle } from './list.js'
import { parse } from './page.js'

const limit = 10 * 1024 * 1024
const headers = {'user-agent': 'agent-footprint/1.1.2 (+https://github.com/deepsearchapp/agent-footprint)'}
const save = 'Save the complete page from a private window and add "file"'

async function get(url, accept) {
  try {
    return await fetch(url, {headers: {...headers, accept}, redirect: 'manual', signal: AbortSignal.timeout(20_000)})
  } catch (error) {
    if (error.name === 'TimeoutError') throw new Error('No answer after 20 seconds')
    // Node.js only says "fetch failed". The reason is behind it, such as a proxy that blocks the site.
    while (error.cause) error = error.cause
    throw new Error('Could not connect: ' + (error.message || error.code))
  }
}

async function body(response) {
  const parts = []
  let size = 0
  try {
    for await (const part of response.body ?? []) {
      size += part.length
      if (size > limit) break
      parts.push(part)
    }
  } catch { throw new Error('The connection broke off') }
  check(size <= limit, 'The page is larger than 10 MB')
  const bytes = Buffer.concat(parts)
  const charset = /charset=["']?([\w-]+)/i.exec((response.headers.get('content-type') ?? '') + ' ' + bytes.subarray(0, 2048).toString('latin1'))?.[1]
  try { return new TextDecoder(charset ?? 'utf-8').decode(bytes) } catch { return new TextDecoder().decode(bytes) }
}

// Reads the listed address and nothing else. A redirect to another site is reported, not followed.
async function download(url) {
  const {host} = address(url)
  for (let hops = 0; hops < 6; hops++) {
    const response = await get(url, 'text/html,application/xhtml+xml')
    const to = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && to) {
      await response.body?.cancel()
      let next
      try { next = address(new URL(to, url).href) } catch { /* Refused below */ }
      check(next, 'It redirects to an address that isn’t a web page')
      check(!/\/(login|signin|sign_in|authwall|checkpoint)\b/i.test(new URL(next.url).pathname), 'It asks visitors to sign in. ' + save)
      check(next.host === host, 'It redirects to ' + next.host + '. If that page is yours, list it instead')
      url = next.url
      continue
    }
    check(response.status === 200, 'The site answered with HTTP ' + response.status + '. ' + save)
    check(/html/i.test(response.headers.get('content-type') ?? 'html'), 'It isn’t an HTML page')
    return {html: await body(response), url}
  }
  throw new Error('It redirects too many times')
}

// Every public commit holds the name and email Git was set up with, which may belong to another account.
// Only read when the list says "commits": true.
async function commits(user) {
  const api = async path => {
    const response = await get('https://api.github.com/' + path, 'application/vnd.github+json')
    const {status} = response
    if (status === 409) return [] // An empty repository
    // A cloud session can limit GitHub to its own repositories and says so here.
    const refusal = status === 403 && (await response.json().catch(() => ({})))?.message
    const hint = refusal && !/rate limit/i.test(refusal) ? refusal : 'It allows 60 requests an hour'
    check(status === 200, 'GitHub answered with HTTP ' + status + ([403, 429].includes(status) ? '. ' + hint : ''))
    const data = JSON.parse(await body(response))
    check(Array.isArray(data))
    return data
  }
  const found = new Map()
  const repos = (await api(`users/${encodeURIComponent(user)}/repos?type=owner&sort=pushed&per_page=30`)).filter(repo => !repo.fork).slice(0, 5)
  for (const {name: repo} of repos) {
    const path = `repos/${encodeURIComponent(user)}/${encodeURIComponent(repo)}/commits?per_page=100`
    const recent = await api(path)
    // In a busy repository your own commits can be further back.
    const older = recent.length < 100 ? [] : await api(path + '&author=' + encodeURIComponent(user))
    for (const {commit, author, committer} of [...recent, ...older]) {
      for (const [person, account] of [[commit?.author, author], [commit?.committer, committer]]) {
        if (typeof person?.email !== 'string') continue
        const who = {email: person.email.toLowerCase(), name: String(person.name ?? user), login: String(account?.login ?? '')}
        const key = JSON.stringify(who)
        if (!found.has(key)) found.set(key, {...who, repo})
      }
    }
  }
  // GitHub links a commit to an account by its email. If it can't, the name on your other commits shows that it's yours.
  const you = login => login.toLowerCase() === user.toLowerCase()
  const names = new Set([user, ...[...found.values()].filter(({login}) => you(login)).map(({name}) => name)].map(name => name.toLowerCase()))
  const people = [...found.values()].map(who => ({...who, own: who.login ? you(who.login) : names.has(who.name.toLowerCase())}))
  const emails = new Map()
  for (const {own, email, repo} of people) if (own && !emails.has(email)) emails.set(email, repo)
  return {commits: [...emails].map(([email, repo]) => ({email, repo})), people}
}

export async function read(profile, folder) {
  const {name} = address(profile.url)
  const page = {name, url: profile.url, saved: Boolean(profile.file), status: 'read', commits: [], people: []}
  try {
    let html, url = profile.url
    if (profile.file) {
      const path = resolve(folder, profile.file)
      try {
        const stat = statSync(path)
        check(stat.isFile() && stat.size <= limit)
        html = readFileSync(path, 'utf8')
      } catch { throw new Error('Could not read the saved page ' + profile.file + ' (up to 10 MB)') }
    } else ({html, url} = await download(profile.url))
    Object.assign(page, parse(html, url))
  } catch (error) {
    return {...page, status: 'not read', reason: error.message}
  }
  // Nobody writes a number like the one in /users/5474073 on their page.
  const user = /\p{L}/u.test(handle(profile.url) ?? '') ? handle(profile.url) : undefined
  const names = (...texts) => !user || texts.join('\n').toLowerCase().includes(user)
  const size = page.shown.length, named = names(page.text, page.title, ...Object.values(page.meta))
  if (size < 100 || size < 300 && named && !names(page.shown)) {
    Object.assign(page, {status: 'partly read', reason: 'It has almost no text until scripts run. ' + save})
  } else if (size < 1000 && !named) {
    Object.assign(page, {status: 'partly read', reason: 'It never mentions “' + user + '”, so it may be a sign-in page. ' + save})
  }
  if (profile.commits) {
    try { Object.assign(page, await commits(name.split('/')[1])) }
    catch (error) { Object.assign(page, {status: 'partly read', reason: 'Commits weren’t read. ' + error.message}) }
  }
  return page
}
