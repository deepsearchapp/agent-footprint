import { randomBytes } from 'node:crypto'
import { unspaced } from './find.js'

export function check(ok, message = 'Invalid data') { if (!ok) throw new Error(message) }

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
// Many Chinese, Japanese and Korean names and places have two characters.
const words = value => value === undefined || Array.isArray(value) && value.length <= 50 &&
  value.every(word => typeof word === 'string' && word.trim().length >= (unspaced.test(word) ? 2 : 3) && word.length <= 200)
const accepts = ['email', 'phone', 'address', 'birthday']

// A few sites keep the account in the query, like news.ycombinator.com/user?id=you.
const account = url => [...url.searchParams].find(([name, id]) => /^(id|u|uid|user|user_?id)$/i.test(name) && id)
// Parts of a site rather than accounts on it: /about, /blog/my-post or /2026/my-post.
const section = /^(about(-?me)?|archives?|articles|bio|blog|contact|home|impressum|imprint|index|links|notes|now|portfolio|posts?|press|projects?|resume|uses|work|writing|(19|20)\d\d|.*\.(html?|php))$/i

// Two spellings of one page: http or https, www., a final slash, a #section and ?tracking don't matter.
export function address(value) {
  let url
  try { url = new URL(value) } catch { return }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return
  const host = url.host.replace(/^(www|m|mobile)\./, '').replace(/^twitter\.com$/, 'x.com')
  const id = account(url)
  return {url: url.href, host, name: host + url.pathname.replace(/\/+$/, '') + (id ? '?' + new URLSearchParams([id]) : '')}
}

export function handle(value) {
  const url = new URL(value)
  const parts = url.pathname.split('/').filter(Boolean)
  const marked = parts.find(part => /^[@~]./.test(part))
  const name = url.host === 'news.ycombinator.com' ? url.searchParams.get('id') : marked ? marked.slice(1)
    : parts.length <= 2 && !account(url) && !parts.some(part => section.test(part)) ? parts.at(-1) : undefined
  return name && /^[\p{L}\d_][\p{L}\d_.-]{2,}$/u.test(name) ? name.toLowerCase() : undefined
}

export function create(urls, mine) {
  check(mine, 'Add --mine to confirm that every page is your own. This tool is not for looking at other people')
  return validate({version: 1, mine: true, key: randomBytes(16).toString('hex'), private: [], profiles: urls.map(url => ({url}))})
}

export function validate(list) {
  check(object(list) && list.version === 1, 'This is not an Agent Footprint list. Make one with agent-footprint init')
  check(list.mine === true, 'The list needs "mine": true, which says that every page in it is your own')
  check(typeof list.key === 'string' && list.key.length >= 16, 'The list needs its "key". Make a new list with agent-footprint init')
  check(words(list.private), '"private" must be a list of up to 50 words or phrases with 3 to 200 characters')
  check(Array.isArray(list.profiles) && list.profiles.length >= 1 && list.profiles.length <= 20, 'List 1 to 20 of your own pages')
  const seen = new Set()
  list.profiles.forEach((profile, i) => {
    const at = 'Page ' + (i + 1)
    const page = object(profile) && typeof profile.url === 'string' && address(profile.url)
    check(page, at + ' needs a full "url" that starts with https:// or http://')
    check(!seen.has(page.name.toLowerCase()), at + ' is in the list twice: ' + page.name)
    seen.add(page.name.toLowerCase())
    for (const field of Object.keys(profile)) {
      check(['url', 'file', 'apart', 'commits', 'accept', 'private'].includes(field), at + ' has an unknown field: ' + field)
    }
    check(['apart', 'commits'].every(field => [undefined, true, false].includes(profile[field])), at + ': "apart" and "commits" are true or false')
    check(profile.file === undefined || typeof profile.file === 'string' && profile.file, at + ': "file" is the path of a saved page')
    check(profile.accept === undefined || Array.isArray(profile.accept) && profile.accept.every(kind => accepts.includes(kind)),
      at + ': "accept" can hold ' + accepts.join(', '))
    check(words(profile.private), at + ': "private" must be a list of words or phrases with 3 to 200 characters')
    check(!profile.commits || /^github\.com\/[\w-]+$/i.test(page.name), at + ': "commits" only works for a GitHub profile')
  })
  return list
}
