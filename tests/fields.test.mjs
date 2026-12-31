// The money and link fields the skills read (`soFarCents`, `previews.thumbnailUrl`) against the API's OpenAPI document:
// a field the API renamed or dropped makes the user's agent report a missing amount as nothing owed, or a file that is
// there as missing. Node built-ins only.
import assert from 'node:assert/strict'
import { relative } from 'node:path'
import { test } from 'node:test'
import { inlineSpans, listSkills, openApiDocument, root } from './skills.mjs'

// A field as the skills name one: camelCase, ending in `Cents` or `Url`, alone or as the last step of a path.
const FIELD = /^(?:[a-z][a-zA-Z0-9]*\.)*([a-z][a-zA-Z0-9]*(?:Cents|Url))$/

/** Every money or link field a Markdown text names in an inline code span, outside fenced code blocks: the field's own name. */
export function fieldsIn(text) {
  return [...new Set(inlineSpans(text).flatMap((span) => FIELD.exec(span)?.slice(1, 2) ?? []))]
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

test('every money or link field a skill names is a property of the OpenAPI document', { skip: noDocument }, () => {
  const names = propertyNames(document)
  for (const suffix of ['Cents', 'Url']) {
    assert.ok([...names].some((name) => name.endsWith(suffix)), `the OpenAPI document declares no field ending in ${suffix}`)
  }
  const problems = listSkills().flatMap((skill) =>
    skill.files.flatMap((file) =>
      fieldsIn(file.text)
        .filter((field) => !names.has(field))
        .map((field) => `${relative(root, file.path)}: ${field}`),
    ),
  )
  assert.deepEqual([...new Set(problems)].sort(), [])
})

test('the field reader of these tests takes fields and paths, and the check refuses a field the document lacks', () => {
  const text = [
    '`soFarCents`, `pricing.amountCents` and `projectedMonthlyCostCents`; not `totalCents()` nor `cents`.',
    '`previews.thumbnailUrl` and `previews.videoUrl`; not `<baseUrl>/runs` nor `url`.',
    '```json',
    '{"estimatedCostCents": "1"}',
    '```',
  ].join('\n')
  assert.deepEqual(fieldsIn(text), ['soFarCents', 'amountCents', 'projectedMonthlyCostCents', 'thumbnailUrl', 'videoUrl'])
  const names = propertyNames({
    components: {
      schemas: {
        Overview: { type: 'object', properties: { soFarCents: { type: 'string' }, pricing: { type: 'object', properties: { amountCents: { type: 'string' } } } } },
        Previews: { type: 'object', properties: { thumbnailUrl: { type: 'string' } } },
      },
    },
  })
  assert.deepEqual(fieldsIn(text).filter((field) => !names.has(field)), ['projectedMonthlyCostCents', 'videoUrl'])
})
