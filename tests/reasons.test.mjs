// The error reasons (`details.reason`) the skills name against the API's OpenAPI document: a reason the API renamed
// or no longer answers sends the user's agent after a failure that does not happen and past the one that does.
// Node built-ins only.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { listSkills, openApiDocument, root } from './skills.mjs'

// `reason` `invoice_not_collectable`, or several: `reason` `free_plan_currency_mismatch` or `free_plan_not_found`.
const REASONS = /`reason` `([a-z][a-z0-9_]*)`((?:(?:, | or |, or )`[a-z][a-z0-9_]*`)*)/g

/** Every reason a Markdown text names after `reason`. */
export function reasonsIn(text) {
  return [...text.matchAll(REASONS)].flatMap(([, first, rest]) => [first, ...[...rest.matchAll(/`([a-z][a-z0-9_]*)`/g)].map(([, each]) => each)])
}

/**
 * Whether an OpenAPI document names `reason`: as a code span in any text of it, alone or as
 * `details.reason: <reason>`, or as a string value (an enum entry).
 */
export function documented(document) {
  const strings = []
  const seen = new Set()
  const walk = (node) => {
    if (typeof node === 'string') strings.push(node)
    if (node === null || typeof node !== 'object' || seen.has(node)) return
    seen.add(node)
    for (const value of Object.values(node)) walk(value)
  }
  walk(document)
  const text = strings.join('\n')
  const values = new Set(strings)
  for (const [, reason] of text.matchAll(/`details\.reason: '?([a-z][a-z0-9_]*)'?`/g)) values.add(reason)
  return (reason) => values.has(reason) || text.includes(`\`${reason}\``)
}

/** Reasons the API answers that its OpenAPI document does not name (tests/undocumented-reasons.txt). */
function undocumented() {
  return new Set(
    readFileSync(join(root, 'tests', 'undocumented-reasons.txt'), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#')),
  )
}

const document = await openApiDocument()
const noDocument = document === null && 'no OpenAPI document: set RFABRIC_OPENAPI or RFABRIC_MCP_URL (README.md, Tests)'

test('every error reason a skill names is one the OpenAPI document names', { skip: noDocument }, () => {
  const isDocumented = documented(document)
  const exempt = undocumented()
  const problems = listSkills().flatMap((skill) =>
    skill.files.flatMap((file) =>
      reasonsIn(file.text)
        .filter((reason) => !exempt.has(reason) && !isDocumented(reason))
        .map((reason) => `${relative(root, file.path)}: ${reason}`),
    ),
  )
  assert.deepEqual([...new Set(problems)].sort(), [])
})

test('tests/undocumented-reasons.txt lists only reasons the OpenAPI document still lacks', { skip: noDocument }, () => {
  const isDocumented = documented(document)
  assert.deepEqual([...undocumented()].filter(isDocumented), [])
})

test('the reason reader of these tests takes one or several reasons, and the check refuses a reason the document lacks', () => {
  assert.deepEqual(
    reasonsIn('| `409` `CONFLICT`, `reason` `free_plan_currency_mismatch` or `free_plan_not_found` | ... `reason` `invoice_not_collectable` and `status` `paid` |'),
    ['free_plan_currency_mismatch', 'free_plan_not_found', 'invoice_not_collectable'],
  )
  const isDocumented = documented({
    paths: {
      '/a': { post: { responses: { 409: { description: 'The invoice is paid (`invoice_not_collectable`)' } } } },
      '/b': { post: { responses: { 409: { description: 'The robot has a pin (`details.reason: already_pinned`)' } } } },
    },
    components: { schemas: { Reason: { type: 'string', enum: ['free_plan_not_found'] } } },
  })
  assert.equal(isDocumented('invoice_not_collectable'), true)
  assert.equal(isDocumented('already_pinned'), true)
  assert.equal(isDocumented('free_plan_not_found'), true)
  assert.equal(isDocumented('quota_lift_out_of_bounds'), false)
})
