// The API error codes the skills name, with their HTTP status, against rFabric's error-code catalog: a code
// the API never answers, or answers with another status, sends the user's agent after a failure that does not
// happen and past the one that does. Node built-ins only.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { listSkills, root } from './skills.mjs'

const CATALOG_PATH = '/api/contract/error-codes'

// An error code with its status as the skills write it: `build_tag_superseded` (409).
const CODE_WITH_STATUS = /`([A-Za-z][A-Za-z0-9_]*)` \(([45]\d\d)\)/g

/** Every `<code>` (<status>) a Markdown text names: `{ code, status }`. */
export function codesIn(text) {
  return [...text.matchAll(CODE_WITH_STATUS)].map(([, code, status]) => ({ code, status: Number(status) }))
}

/** Why the catalog (code -> HTTP status) disagrees with a code a skill names, or null when it agrees. */
export function codeProblem({ code, status }, catalog) {
  if (!catalog.has(code)) return `${code} is not in the error-code catalog`
  const answered = catalog.get(code)
  return answered === status ? null : `${code} is answered with ${answered}, not ${status}`
}

/** Codes the API answers without listing them in its catalog (tests/uncatalogued-error-codes.txt). */
function uncatalogued() {
  return new Set(
    readFileSync(join(root, 'tests', 'uncatalogued-error-codes.txt'), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#')),
  )
}

/**
 * The error-code catalog as code -> HTTP status: the file RFABRIC_ERROR_CODES names (`{codes: [...]}` as the
 * contract export writes it, or the route's `{data: [...]}`), else what the deployment of RFABRIC_MCP_URL serves
 * at /api/contract/error-codes with bearer RFABRIC_MCP_TOKEN. Null when neither is set.
 */
async function errorCodes() {
  let body
  const file = process.env.RFABRIC_ERROR_CODES
  if (file) body = JSON.parse(readFileSync(file, 'utf8'))
  else {
    const mcpUrl = process.env.RFABRIC_MCP_URL
    const token = process.env.RFABRIC_MCP_TOKEN
    if (!mcpUrl || !token) return null
    const url = new URL(CATALOG_PATH, mcpUrl)
    const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } })
    if (!response.ok) throw new Error(`${url} answered ${response.status} ${await response.text()}`)
    body = await response.json()
  }
  const entries = body.codes ?? body.data
  if (!Array.isArray(entries) || entries.length === 0) throw new Error('the error-code catalog lists no code')
  return new Map(entries.map((entry) => [entry.code, entry.httpStatus]))
}

const catalog = await errorCodes()
const noCatalog = catalog === null && 'no error-code catalog: set RFABRIC_MCP_URL and RFABRIC_MCP_TOKEN, or RFABRIC_ERROR_CODES (README.md, Tests)'

test('every error code a skill names with its HTTP status is in the error-code catalog with that status', { skip: noCatalog }, () => {
  const exempt = uncatalogued()
  const problems = listSkills().flatMap((skill) =>
    skill.files.flatMap((file) =>
      codesIn(file.text)
        .filter((named) => !exempt.has(named.code))
        .map((named) => codeProblem(named, catalog))
        .filter((problem) => problem !== null)
        .map((problem) => `${relative(root, file.path)}: ${problem}`),
    ),
  )
  assert.deepEqual([...new Set(problems)].sort(), [])
})

test('tests/uncatalogued-error-codes.txt lists only codes the catalog still lacks', { skip: noCatalog }, () => {
  assert.deepEqual([...uncatalogued()].filter((code) => catalog.has(code)), [])
})

test('the code reader of these tests takes `code` (status) pairs, and the check refuses an unknown code and a wrong status', () => {
  const named = codesIn('| `build_tag_superseded` (409), `details` `recipeHash` | ... `repository_already_connected` (409) and `x` (2024) and 409 `y` |')
  assert.deepEqual(named, [
    { code: 'build_tag_superseded', status: 409 },
    { code: 'repository_already_connected', status: 409 },
  ])
  const sample = new Map([['build_tag_superseded', 409]])
  assert.equal(codeProblem({ code: 'build_tag_superseded', status: 409 }, sample), null)
  assert.equal(codeProblem({ code: 'build_tag_superseded', status: 422 }, sample), 'build_tag_superseded is answered with 409, not 422')
  assert.equal(codeProblem({ code: 'image_access_denied', status: 422 }, sample), 'image_access_denied is not in the error-code catalog')
})
