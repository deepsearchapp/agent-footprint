const day = text => text.slice(0, 16).replace('T', ' ') + ' UTC'
const many = (count, one, more = one + 's') => count + ' ' + (count === 1 ? one : more)
const nouns = {email: 'Email', phone: 'Phone number', address: 'Street address', birthday: 'Birthday', private: 'Private word'}
const ties = {link: 'Link', name: 'Same name', username: 'Same username', email: 'Same email', phone: 'Same phone number',
  picture: 'Picture', tracker: 'Same tracking ID'}

function line({kind, by, value, where, hidden, pages}) {
  const what = kind === 'tie' ? ties[by] + (['link', 'picture'].includes(by) ? ': ' : ' as ' + pages[1] + ': ') + value : nouns[kind] + ': ' + value
  return '  ✗ ' + what + '\n      ' + (hidden ? 'not visible on the page, found in the ' : 'in the ') +
    where.replace(/^link$/, by === 'link' ? 'page’s links' : 'page’s contact links')
}

export function render({pages, findings, review}) {
  const count = status => pages.filter(page => page.status === status).length
  const unread = pages.length - count('read')
  const lines = ['Agent Footprint · ' + many(pages.length, 'page') + ' · ' + (review ? review + ' to review' : 'nothing to review') +
    (unread ? ' · ' + unread + ' not fully read' : '')]

  // Pages you keep apart come first. A tie is listed under the page that should be separate.
  for (const page of [...pages].sort((a, b) => b.apart - a.apart)) {
    const mine = findings.filter(finding => finding.review && finding.kind !== 'mismatch' && finding.pages[0] === page.name)
    if (!mine.length && page.status === 'read' && !page.apart) continue
    lines.push('', page.name + (page.apart ? '  (keep apart)' : ''))
    if (page.status !== 'read') lines.push('  ? ' + page.status[0].toUpperCase() + page.status.slice(1) + '. ' + page.reason)
    lines.push(...mine.sort((a, b) => (b.kind === 'tie') - (a.kind === 'tie')).map(line))
    if (!mine.length && page.status === 'read') lines.push('  No ties found to your other pages')
  }

  const clashes = findings.filter(finding => finding.kind === 'mismatch')
  if (clashes.length) {
    lines.push('', 'Your pages disagree')
    for (const {by, value} of clashes) lines.push('  ✗ ' + by[0].toUpperCase() + by.slice(1), ...value.split(' · ').map(part => '      ' + part))
  }

  const known = findings.filter(finding => !finding.review)
  const links = known.filter(({kind}) => kind === 'tie').map(({value}) => value)
  const linked = links.flatMap((value, i) => {
    const back = links.indexOf(value.split(' → ').reverse().join(' → '))
    return back < 0 ? [value] : back > i ? [value.replace('→', '↔')] : []
  })
  const facts = kinds => [...new Set(known.filter(({kind}) => kinds.includes(kind)).map(({value}) => value))].join(' · ')
  const also = [['names', facts(['name'])], ['places', facts(['location'])], ['employers', facts(['employer'])],
    ['accepted', facts(['email', 'phone', 'address', 'birthday'])], ['links', linked.join('\n             ')]].filter(([, value]) => value)
  if (also.length) lines.push('', 'Also public', ...also.map(([name, value]) => '  ' + name.padEnd(11) + value))
  if (unread) lines.push('', 'A page that wasn’t fully read isn’t clean. It’s unchecked.')
  return lines.join('\n')
}

export function renderChanges({from, to, added, gone, unknown, unread}) {
  const lines = ['Agent Footprint · ' + day(from) + ' → ' + day(to),
    many(added.length, 'new finding') + ' · ' + gone.length + ' gone · ' + unknown.length + ' unknown']
  const show = finding => finding.kind === 'mismatch' ? '  ✗ Your pages disagree about your ' + finding.by + '\n      ' + finding.value : line(finding)
  for (const [title, findings, mark] of [['New', added, '✗'], ['Gone', gone, '✓'], ['Unknown, because a page wasn’t fully read or left the list', unknown, '?']]) {
    if (findings.length) lines.push('', title, ...findings.map(finding => '  ' + finding.pages[0] +
      (finding.first_read ? '  (not fully read last time, so this may not be new)' : '') + '\n' + show(finding).replace('✗', mark)))
  }
  if (unread.length) lines.push('', 'Not fully read', ...unread.map(({name, reason}) => '  ? ' + name + '. ' + reason))
  return lines.join('\n')
}
