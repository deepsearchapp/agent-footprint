// Turns HTML into what the checks need: the text a visitor sees, the links, and the data behind the page.
const named = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', commat: '@', period: '.', middot: '·', bull: '•',
  ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', hellip: '…', copy: '©'}

export const decode = text => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));/gi, (all, dec, hex, name) => {
  if (name) return named[name.toLowerCase()] ?? all
  const code = dec ? Number(dec) : parseInt(hex, 16)
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' '
})
export const squash = text => text.replace(/\s+/g, ' ').trim()

const empty = new Set('area base br col embed hr img input link meta source track wbr'.split(' '))
const inline = new Set('a abbr b bdi bdo cite code data em font i kbd label mark q s small span strong sub sup time u var wbr'.split(' '))
const facts = new Set(['name', 'worksFor', 'homeLocation', 'address', 'streetAddress', 'telephone', 'email', 'birthDate'])

function readTag(html, at) {
  const attr = /[\s/]*([^\s=>/][^\s=>/]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/y
  const attrs = {}
  attr.lastIndex = at
  for (let found; (found = attr.exec(html));) {
    at = attr.lastIndex
    attrs[found[1].toLowerCase()] ??= decode(found[2] ?? found[3] ?? found[4] ?? '')
  }
  const end = html.indexOf('>', at)
  return {attrs, end: end < 0 ? html.length : end + 1}
}

export function parse(html, base) {
  const page = {text: '', title: '', meta: {}, links: [], props: [], data: [], source: ''}
  const open = [] // Elements with an itemprop or itemscope, and the svg and template elements to skip
  let text = '', at = 0
  const say = part => {
    if (open.some(item => item.skip)) return
    text += part
    for (const item of open) if (item.prop) item.text += part
  }
  while (at < html.length) {
    const next = html.indexOf('<', at)
    say(decode(html.slice(at, next < 0 ? html.length : next)))
    if (next < 0) break
    if (html.startsWith('<!--', next)) {
      const end = html.indexOf('-->', next + 4)
      at = end < 0 ? html.length : end + 3
      continue
    }
    const start = /<(\/?)([a-z][\w:-]*)/iy
    start.lastIndex = next
    const found = start.exec(html)
    if (!found) {
      if (/[!?/]/.test(html[next + 1] ?? '')) at = (html.indexOf('>', next) + 1) || html.length
      else { say('<'); at = next + 1 }
      continue
    }
    const tag = found[2].toLowerCase()
    const {attrs, end} = readTag(html, start.lastIndex)
    at = end
    if (!inline.has(tag)) say('\n')
    if (found[1]) {
      for (const item of open) if (item.tag === tag) item.depth--
      for (let i = open.length - 1; i >= 0; i--) {
        if (open[i].depth) continue
        const [{prop, text: value}] = open.splice(i, 1)
        if (prop) page.props.push([prop, squash(value)])
      }
      continue
    }
    for (const item of open) if (item.tag === tag && !empty.has(tag)) item.depth++

    if (['script', 'style', 'title', 'textarea'].includes(tag)) {
      const close = new RegExp('</' + tag, 'gi')
      close.lastIndex = at
      const stop = close.exec(html)?.index ?? html.length
      const inside = html.slice(at, stop)
      at = stop
      if (tag === 'title') page.title ||= squash(decode(inside))
      if (tag === 'script' && /ld\+json/i.test(attrs.type ?? '')) {
        try { page.data.push(JSON.parse(inside)) } catch { /* Broken data on a page is still searched as source */ }
      }
      continue
    }
    if (tag === 'meta' && attrs.content !== undefined) {
      const name = (attrs.name ?? attrs.property ?? '').toLowerCase()
      if (name) page.meta[name] ??= squash(attrs.content)
    }
    if (tag === 'base' && attrs.href) try { base = new URL(attrs.href, base).href } catch { /* Keep the page address */ }
    if ((tag === 'a' || tag === 'area' || tag === 'link' && /\bme\b/i.test(attrs.rel ?? '')) && attrs.href) {
      try { page.links.push({url: new URL(attrs.href.trim(), base).href, seen: tag !== 'link'}) } catch { /* Not an address */ }
    }

    // Names inside a product, a review or a code project aren't the owner's.
    const scope = open.findLast(item => item.scope)
    const prop = !scope || scope.person ? (attrs.itemprop ?? '').split(/\s+/).find(name => facts.has(name)) : undefined
    if (prop && attrs.content !== undefined) page.props.push([prop, squash(attrs.content)])
    const skip = tag === 'svg' || tag === 'template'
    const wanted = prop && attrs.content === undefined
    if (open.length >= 100 || open.some(item => item.skip)) continue
    if (!empty.has(tag) && (skip || wanted || attrs.itemscope !== undefined)) {
      open.push({tag, depth: 1, skip, prop: wanted && prop, text: '', scope: attrs.itemscope !== undefined,
        person: /\/(Person|ProfilePage|PostalAddress)$/i.test(attrs.itemtype ?? '')})
    }
  }
  page.text = text.split('\n').map(squash).filter(Boolean).join('\n')
  // Page data often writes @ and / as \u0040 and \/.
  page.source = decode(html.replace(/\\u00([0-7][\da-f])/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replaceAll('\\/', '/'))
  return page
}
