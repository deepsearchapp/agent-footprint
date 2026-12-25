// Reads real pages. octocat is GitHub's own demo account and deepsearchapp is ours.
import assert from 'node:assert/strict'
import { create } from '../src/list.js'
import { audit } from '../src/report.js'

const list = create(['https://github.com/octocat', 'https://github.com/deepsearchapp', 'https://deepsearch.app', 'https://www.npmjs.com/~deepsearchapp'], true)
list.profiles[0].commits = true
const {pages, findings} = await audit(list, '.')
const has = (page, kind, value) => findings.some(finding => finding.pages[0] === page && finding.kind === kind && value.test(finding.value))

assert.deepEqual(pages.slice(0, 3).map(({status, reason}) => reason ?? status), ['read', 'read', 'read'])
assert.ok(has('github.com/octocat', 'name', /^The Octocat$/) && has('github.com/octocat', 'location', /^San Francisco$/))
assert.ok(has('github.com/octocat', 'email', /^o•••@/), 'an email from public commits')
assert.ok(findings.some(({by, value}) => by === 'link' && value === 'github.com/deepsearchapp → deepsearch.app'))
console.log(pages.map(({name, status, reason}) => name + ': ' + status + (reason ? '. ' + reason : '')).join('\n'))
