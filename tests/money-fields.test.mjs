// The money fields the skills read (`soFarCents`, `pricing.amountCents`) against the API's OpenAPI document: an amount
// field the API renamed or dropped makes the user's agent report a missing number as nothing owed, or invent one.
// Node built-ins only.
import assert from 'node:assert/strict'
import { relative } from 'node:path'
import { test } from 'node:test'
import { inlineSpans, listSkills, openApiDocument, root } from './skills.mjs'

// An amount as the skills name one: a camelCase field ending in `Cents`, alone or as the last step of a path.
const MONEY_FIELD = /^(?:[a-z][a-zA-Z0-9]*\.)*([a-z][a-zA-Z0-9]*Cents)$/

/** Every money field a Markdown text names in an inline code span, outside fenced code blocks: the field's own name. */
export function moneyFieldsIn(text) {
  return [...new Set(inlineSpans(text).flatMap((span) => MONEY_FIELD.exec(span)?.slice(1, 2) ?? []))]
}

/** Every property name an OpenAPI document declares, in any schema. */
export function propertyNames(document) {
  const names = new Set()
  const seen = new Set()
  const walk = (node) => {
    if (node === null || typeof node !== 'object' || seen.has(node)) return
    seen.add(node)
    if (node.properties !== null && typeof node.properties === 'object' && !Array.isArray(node.properties)) {
      for (const name of Object.keys(node.properties)) names.add(name)
    }
    for (const value of Object.values(node)) walk(value)
  }
  walk(document)
  return names
}

const document = await openApiDocument()
const noDocument = document === null && 'no OpenAPI document: set RFABRIC_OPENAPI or RFABRIC_MCP_URL (README.md, Tests)'

test('every money field a skill names is a property of the OpenAPI document', { skip: noDocument }, () => {
  const names = propertyNames(document)
  assert.ok([...names].some((name) => name.endsWith('Cents')), 'the OpenAPI document declares no money field')
  const problems = listSkills().flatMap((skill) =>
    skill.files.flatMap((file) =>
      moneyFieldsIn(file.text)
        .filter((field) => !names.has(field))
        .map((field) => `${relative(root, file.path)}: ${field}`),
    ),
  )
  assert.deepEqual([...new Set(problems)].sort(), [])
})

test('the money field reader of these tests takes fields and paths, and the check refuses a field the document lacks', () => {
  const text = [
    '`soFarCents`, `pricing.amountCents` and `projectedMonthlyCostCents`; not `totalCents()` nor `cents`.',
    '```json',
    '{"estimatedCostCents": "1"}',
    '```',
  ].join('\n')
  assert.deepEqual(moneyFieldsIn(text), ['soFarCents', 'amountCents', 'projectedMonthlyCostCents'])
  const names = propertyNames({
    components: { schemas: { Overview: { type: 'object', properties: { soFarCents: { type: 'string' }, pricing: { type: 'object', properties: { amountCents: { type: 'string' } } } } } } },
  })
  assert.deepEqual(moneyFieldsIn(text).filter((field) => !names.has(field)), ['projectedMonthlyCostCents'])
})
