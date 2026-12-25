import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { address, check, handle } from './list.js'
import { parse } from './page.js'

const limit = 10 * 1024 * 1024
const headers = {'user-agent': 'agent-footprint/1.0.0 (+https://github.com/deepsearchapp/agent-footprint)'}
const save = 'Save it from a private window and add "file"'

async function get(url, accept) {
  try {
    return await fetch(url, {headers: {...headers, accept}, redirect: 'manual', signal: AbortSignal.timeout(20_000)})
  } catch (error) {
    throw new Error(error.name === 'TimeoutError' ? 'No answer after 20 seconds' : 'Could not connect')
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

// GitHub puts the author's email in every public commit. Only read when the list says "commits": true.
async function commits(user) {
  const api = async path => {
    const response = await get('https://api.github.com/' + path, 'application/vnd.github+json')
    if (response.status === 409) return [] // An empty repository
    check(response.status === 200, 'GitHub answered with HTTP ' + response.status +
      ([403, 429].includes(response.status) ? '. It allows 60 requests an hour' : ''))
    const data = JSON.parse(await body(response))
    check(Array.isArray(data))
    return data
  }
  const found = new Map()
  const repos = (await api(`users/${encodeURIComponent(user)}/repos?type=owner&sort=pushed&per_page=30`)).filter(repo => !repo.fork).slice(0, 5)
  for (const {name} of repos) {
    for (const {commit} of await api(`repos/${encodeURIComponent(user)}/${encodeURIComponent(name)}/commits?author=${encodeURIComponent(user)}&per_page=100`)) {
      const email = commit?.author?.email
      if (typeof email === 'string' && !found.has(email.toLowerCase())) found.set(email.toLowerCase(), name)
    }
  }
  return [...found].map(([email, repo]) => ({email, repo}))
}

export async function read(profile, folder) {
  const {name} = address(profile.url)
  const page = {name, url: profile.url, saved: Boolean(profile.file), status: 'read', commits: []}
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
  const user = handle(profile.url)
  const shown = [page.text, page.title, ...Object.values(page.meta)].join('\n').toLowerCase()
  if (page.text.length < 100) Object.assign(page, {status: 'partly read', reason: 'It has almost no text until scripts run. ' + save})
  else if (user && !shown.includes(user)) {
    Object.assign(page, {status: 'partly read', reason: 'It never mentions “' + user + '”, so it may be a sign-in page. ' + save})
  }
  if (profile.commits) {
    try { page.commits = await commits(user) }
    catch (error) { Object.assign(page, {status: 'partly read', reason: 'Commits weren’t read. ' + error.message}) }
  }
  return page
}
