// Finds phone numbers in ordinary text. People write them in many ways, and dates, prices and IDs can look much the same.
// ٠٢١, ۰۲۱ and ０２１ are all 021.
const latin = text => text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, digit => digit.charCodeAt(0) & 15)
  .replace(/[\uff08\uff09\uff0b\uff0d\uff0f-\uff19\uff21-\uff3a\uff41-\uff5a]/g, sign => String.fromCharCode(sign.charCodeAt(0) - 0xfee0))
export const digits = text => latin(text).replace(/\D/g, '')

const gap = '[ ()./\\u2010-\\u2015\\u2212-]'
// A number ends where no other digit can belong to it. What may follow is a time of day, an extension as in 123-4567(89),
// or a second number that starts with 8 (495).
const end = `(?![\\w@]|:\\d|(?!\\(\\d{1,5}\\)(?![ -]?\\d))${gap}(?!\\d?\\d:\\d|[78] ?\\()\\d)(?<! [78](?= ?\\())`
const number = new RegExp('(?<![\\d_+/]|\\d[.,:]|[\\p{Lu}\\p{Ll}](?<!tel|fax|phone|тел|факс))(?:' + [
  '(?:\\([2-9]\\d\\d\\) ?|[2-9]\\d\\d[.-])\\d{3}[.-]\\d{4}(?![\\w@]|[.-]\\w)', // 202-555-0142 202-555-0143
  '\\(?0[1-9]\\d\\)?(?:[ -]?\\d){6,8}(?= 0[1-9]\\d{1,2}[ -]?\\d)', // 0532 123 45 67 0532 123 45 68
  '86(?:[ -]?1[3-9]\\d{9}|-\\d{2,3}- ?\\d{7,8})(?![\\w-])',
  `\\(?(?:\\+{1,2}|00) ?\\(?\\d(?:${gap}{0,4}\\d){6,14}${end}`,
  `\\(?\\d(?:${gap}{0,3}\\d){6,11}(?!,\\d)${end}`].join('|') + ')', 'giu')
const codes = '1|7|2[07]|3[0-469]|4[013-9]|5[1-8]|6[0-6]|8[1246]|9[0-58]|(?:2[1-69]|3[578]|42|5[09]|6[789]|8[0578]|9[679])\\d'
const international = new RegExp(`^(?:[17]\\d{10}|(?![17])(?:${codes})\\d{6,})$`)

// "Phone", "call us" or "contact" right before a number, in the languages most pages are written in
const phone = 't[eéèê]l[eéè]?(?:f|ph)|phone|handy|m[oó]bil|m[oó]vil|cel(?:l|ular)|whats ?app|viber|hot-?line|infolin|toll.?free|numero verde|num[eé]ro vert|fax|faks|telp|appele|appelez|' +
  'anruf|chiama|ll[aá]m|ligue|zadzwo|aray|телефон|факс|τηλ|điện thoại|هاتف|تماس|تلفن|تليفون|موبايل|موبایل|جوال|واتس|טלפון|โทร'
const brief = 'tel|tél|telf|tlf|tlfn|tfn|tfno|ph|mob|cel|gsm|sms|natel|cep|kom|puh|call|ring|dial|bel|тел|моб|טל|đt|sđt'
const introduced = new RegExp('(?:' + [
  `(?<!\\p{L})(?:(?:${phone})\\p{L}*|(?:${brief})(?!\\p{L}))\\D{0,24}`,
  '(?<!\\p{L})(?:conta[ct]|kontak|контакт|iletişim)\\p{L}*(?: \\p{L}{2,3})?[^\\p{L}\\d]{1,8}',
  '(?:电话|電話|手机|手機|热线|熱線|專線|联系我们|联系方式|传真|傳真|携帯|전화|팩스|휴대폰|연락처)[^\\p{L}\\d]{0,8}',
  '(?:^|[\\n|•·(/,;] ?)[tmpf][.:)]{1,2}[ \\n]?', '(?:^|[\\n|•·] ?)[tmpf] ', '[☎✆📞📱🕿]\\D{0,4}'].join('|') + ')$', 'iu')

const date = new RegExp([
  '(?<!\\d)\\d{1,2}([./-]) ?\\d{1,2}\\1 ?(?:1[3-9]|20|25)\\d\\d(?!\\d)', '(?<!\\d)(?:1[3-9]|20|25)\\d\\d([./-])\\d{1,2}\\2\\d{1,2}(?!\\d)',
  '(?<!\\d)(?:19|20)\\d\\d ?[/\\u2010-\\u2015-] ?(?:\\d?\\d[./])?(?:19|20)\\d\\d(?!\\d)', '(?<!\\d)\\d\\d\\. (?:19|20)\\d\\d(?!\\d)',
  '(?<![\\d/-]|\\d\\.|\\) ?)(?:[0-2]?\\d|3[01])([./-])(?:[0-2]?\\d|3[01])\\3\\d\\d(?!\\3?\\d)'].join('|'))
// Opening hours, a price, "p. 364 (1987)" and personal tax numbers
const other = /^\d{1,2}\.\d\d ?[/\u2010-\u2015 -] ?\d{1,2}\.\d\d(?!\.\d)|^\d+\.\d\d$|\((?:1[5-9]|20)\d\d\)?$|^\d{3}\.\d{3}\.\d{3}-\d\d$|^\d{3}-\d\d-\d{4,5}$/
const label = new RegExp('(?:(?<!\\p{L})(?:ISBN|ISSN|EAN|GTIN|UPC|SKU|VAT|IVA|USt|UID|NIP|KRS|REGON|CNPJ|CPF|SIRET|SIREN|ABN|ACN|IBAN|BTW|TVA|KvK|KBO|BCE|HRB|C\\.?F|QQ|Q Q|' +
  'Order|ID|Ref|Art\\.?-?(?:Nr|No|N[º°]))|steuer\\p{L}*|bestell\\p{L}*|ondernemings\\p{L}*|备|№)[^\\p{L}\\d]{0,4}(?:(?:no|nr|number|id|n)[^\\p{L}\\d]{0,3})?$', 'iu')
// The start of a bank account, or the state in front of a US postcode
const account = /(?:\b[A-Z]{2}\d\d(?: ?[\dA-Z]{4})*|\b[A-Z]{2},?|(?<!\d)\d{4}) $/

function plausible(found, before, after, next) {
  const value = digits(found), size = value.length, groups = found.replace('(0)', ' ').match(/\d+/g)
  const plus = /^\(?\+/.test(found), hinted = next || introduced.test(before)
  if (/\S-$/.test(before) && !hinted || label.test(before) || /0{6}|^[01]+$/.test(value)) return false
  // "Cep" is a mobile phone in Turkish and a postcode in Brazil.
  if (size === 8 && /\bcep\W*$/i.test(before)) return false
  // 08 09 10 11 12
  if (groups.length > 2 && groups.every((group, i) => !i || group - groups[i - 1] === 1)) return false
  // Single digits are a list or a table, except one for an area or an extension.
  const single = groups.slice(1).filter(group => group.length === 1).length
  if (single < 3 && international.test(value.replace(/^00/, ''))) {
    if (plus) return true
    if (/^\(?00 ?\(?(?:[2-9]|[17]\D)/.test(found) && size > 10 && !account.test(before) && !date.test(found)) return true
  }
  if (plus && !/^\(?\+0[1-9]/.test(found) || single > 1 || date.test(found) || other.test(found)) return false
  if (/^[2-69]\D/.test(found) || /^[178]\D/.test(found) && size !== 11) return false
  if (hinted) return true

  // Without a hint, the number has to be written the way only phone numbers are.
  const bare = !/\p{L}/u.test((before.slice(before.lastIndexOf('\n') + 1) + after.split('\n', 1)[0]).replace(/\([^()]*\)/g, ''))
  if (/^1[3-9]\d(?:\d{8}|[ -]\d{4}[ -]\d{4})$/.test(found) && /\p{Script=Han}/u.test(before + after)) return true // 138 0013 8000
  if (/^1[568]\d\d-\d{4}$/.test(found) && /\p{Script=Hangul}/u.test(before + after) && !/-(?:1[6-9]|20)/.test(found)) return true // 1588-0142
  if (/^86(?:[ -]?1[3-9]\d{9}|-\d{2,3}- ?\d{7,8})$/.test(found)) return true // 86-138 0013 8000
  if (groups[0].length === size) return bare && /^(?:\(?0(?:[1-9]\d{8,9}|1[5-7]\d{9})|[78]9\d{9})$/.test(found)
  if (/^\(?(?:1[ .-]?)?(?:\(?\d{3}\) ?\d{3}[ .-]?|\d{3}[ .-]\d{3}[.-])\d{4}$/.test(found)) return true // 202-555-0142
  if (account.test(before) || /^\d{6}-\d{4}$|\d\D+\d.*\//.test(found)) return false
  if (/^[78][ -]?(?:\(\d{3}\)[ -]?|\d{3}[ -])\d(?:[ -]?\d){6}$|^(?:[78] ?)?\(\d{4,5}\) ?\d\d?(?:-\d\d){2}$/.test(found)) return true // 8 (495) 123-45-67
  // Only French numbers are pairs from the start, and they have five.
  if (groups.length > 3 && groups.slice(0, 3).every(group => group.length === 2) && (groups.length !== 5 || !/^\(?0/.test(found))) return false
  if (/^\(?\+?0\)?[ (-]{0,2}[1-9]/.test(found) && size >= 9 || /^0[1-9]\d? ?[/\u2010-\u2015-] ?\d[\d ]+$/.test(found) && size === 8) return true // 0532 123 45 67
  if (/^\((?!(?:19|20)\d\d\))\d{2,4}\)[^(]+$/.test(found) && size >= 9 && size <= 11) return true // (11) 3087-9292
  if (single || /\d $/.test(before)) return false
  if (/^[2-9]\d\d \d{3} \d{4}$|^[2-9]\d{1,2} (?:\d{3}|\d\d) \d\d \d\d$/.test(found) && size > 8) return true // 93 220 47 56
  return bare && size >= 9 && size <= 11 && !/^\d\d(?: \d{3}){2,3}$/.test(found) &&
    /^(?:\d{2,5}[ -]\d{2,5}([ -])\d{2,5}(?:\1\d{2,5})*|\d{5} \d{5}|\d{2,4} \d{6,8})$/.test(found) // 797 024 013 on a line of its own
}

export function* phones(text) {
  // 050-3464-3047/075-873-3122
  text = latin(text).replace(/[/,](?<=\d(?:[ ()-]?\d){6}[/,])(?=[+(]?\d(?:[ ()-]{0,2}\d){6})/g, ' $& ')
  for (let at = 0, last = -99, match; number.lastIndex = at, match = number.exec(text);) {
    const [found] = match, {index} = match
    at = index + found.length
    // "030 123456 or 030 123457"
    const next = index - last < 16 && /^[^\p{L}\d\n]{0,8}(?:\p{L}{1,5}[^\p{L}\d\n]{1,4})?$/u.test(text.slice(last, index))
    const value = found.replace(/(?<=\d(?:\D*\d){8}) ?\/ ?\d{1,2}$/, '')
    if (plausible(value, text.slice(Math.max(0, index - 40), index), text.slice(at, at + 80), next)) {
      last = at
      yield value
    } else at = index + /^\D*\d+/.exec(found)[0].length
  }
}

// +44 (0)20 7946 0958, +44 20 7946 0958 and 020 7946 0958 are one number. Mexico and Argentina add a digit for mobiles abroad.
const split = new RegExp(`^(?:(52)1(?=\\d{10}$)|(54)9(?=\\d{10}$)|(${codes})0?)(\\d{7,})$`)
function alike(a, b) {
  const [x, y] = [a, b].map(value => {
    const bare = value.replace(/^0+/, '')
    // One zero at the start means there's no country code.
    const [, mexico, argentina, code, home] = /^0[1-9]/.test(value) ? [] : split.exec(bare) ?? []
    return {bare, home, full: (mexico ?? argentina ?? code) + home}
  })
  return x.bare === y.bare || x.home === y.bare || y.home === x.bare || Boolean(x.home) && x.full === y.full
}
// At home, +7 is written as 8 and +36 as 06.
const abroad = value => value.replace(/^8(?=\d{10}$)/, '7').replace(/^06(?=\d{8,9}$)/, '36')
export const same = (a, b) => a.slice(-7) === b.slice(-7) && (alike(a, b) || alike(abroad(a), abroad(b)))
