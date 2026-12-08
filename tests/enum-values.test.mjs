// The enum values the skills give a field against the API's OpenAPI document: a value the API renamed or never
// had sends the user's agent into a refused request or a filter that matches nothing. Node built-ins only.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { test } from 'node:test'
import { listSkills, root } from './skills.mjs'

// The OpenAPI document the api serves in local and dev deployments.
const DOCUMENT_PATH = '/docs/swagger.json'

// A value as the skills write one: lowercase, `_` or `-`; never a JSON literal.
const VALUE = /^(?!(?:null|true|false)$)[a-z][a-z0-9_-]*$/
// `field` `value`, optionally followed by ` or `value``: `executionTargetType` `robot` or `fleet`.
const INLINE = /`([a-zA-Z][a-zA-Z0-9]*)` `([^`\n]+)`((?: or `[^`\n]+`)*)/g
// A table cell that is only values: `scripted`, `human`, `hybrid`.
const VALUE_CELL = /^`[^`]+`(?:(?:, | or |, or )`[^`]+`)*$/

/**
 * The string enums of an OpenAPI document by property name, `name -> Set of values`, for the property names that are
 * a string enum wherever the document declares them. A name that is a free string, a number or an object anywhere
 * (`status`, `reason`, `result`) has no single set of values and is left out.
 */
export function enumsByProperty(document) {
  const resolve = (schema) => (schema?.$ref ? schema.$ref.split('/').slice(1).reduce((node, key) => node?.[key], document) : schema)
  const enumOf = (schema) => {
    const target = resolve(schema)
    if (target === null || typeof target !== 'object') return null
    if (Array.isArray(target.enum)) {
      const values = target.enum.filter((value) => typeof value === 'string')
      return values.length > 0 ? values : null
    }
    for (const key of ['anyOf', 'oneOf', 'allOf']) {
      if (!Array.isArray(target[key])) continue
      const values = target[key].map(enumOf).filter((each) => each !== null).flat()
      if (values.length > 0) return values
    }
    return target.type === 'array' ? enumOf(target.items) : null
  }
  const enums = new Map()
  const other = new Set()
  const declare = (name, schema) => {
    const values = enumOf(schema)
    if (values === null) {
      other.add(name)
      return
    }
    if (!enums.has(name)) enums.set(name, new Set())
    for (const value of values) enums.get(name).add(value)
  }
  const seen = new Set()
  const walk = (node) => {
    if (node === null || typeof node !== 'object' || seen.has(node)) return
    seen.add(node)
    if (node.properties !== null && typeof node.properties === 'object' && !Array.isArray(node.properties)) {
      for (const [name, schema] of Object.entries(node.properties)) declare(name, schema)
    }
    for (const value of Object.values(node)) walk(value)
  }
  walk(document)
  for (const operations of Object.values(document.paths ?? {})) {
    for (const operation of Object.values(operations ?? {})) {
      for (const parameter of operation?.parameters ?? []) declare(parameter.name, resolve(parameter).schema)
    }
  }
  for (const name of other) enums.delete(name)
  return enums
}

/** Every value a Markdown text gives one of `enums`' fields, outside fenced code blocks: `{ field, value }`. */
export function namedValues(text, enums) {
  const prose = text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '')
  const named = []
  for (const [, field, first, rest] of prose.matchAll(INLINE)) {
    if (!enums.has(field)) continue
    for (const value of [first, ...[...rest.matchAll(/`([^`\n]+)`/g)].map(([, each]) => each)]) {
      if (VALUE.test(value)) named.push({ field, value })
    }
  }
  for (const line of prose.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim())
    if (cells.length < 4) continue
    const field = /^`([a-zA-Z][a-zA-Z0-9]*)`$/.exec(cells[1])?.[1]
    if (field === undefined || !enums.has(field) || !VALUE_CELL.test(cells[2])) continue
    for (const [, value] of cells[2].matchAll(/`([^`]+)`/g)) if (VALUE.test(value)) named.push({ field, value })
  }
  return named
}

/**
 * The OpenAPI document: the file RFABRIC_OPENAPI names (the api's `getSpec()` written out), else what the deployment
 * of RFABRIC_MCP_URL serves at /docs/swagger.json (local and dev only). Null when neither is set.
 */
async function openApiDocument() {
  const file = process.env.RFABRIC_OPENAPI
  if (file) return JSON.parse(readFileSync(file, 'utf8'))
  const mcpUrl = process.env.RFABRIC_MCP_URL
  if (!mcpUrl) return null
  const url = new URL(DOCUMENT_PATH, mcpUrl)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}: set RFABRIC_OPENAPI for a deployment that serves no document`)
  return response.json()
}

const document = await openApiDocument()
const noDocument = document === null && 'no OpenAPI document: set RFABRIC_OPENAPI or RFABRIC_MCP_URL (README.md, Tests)'

test('every enum value a skill gives a field is a value of that field in the OpenAPI document', { skip: noDocument }, () => {
  const enums = enumsByProperty(document)
  assert.ok(enums.size > 0, 'the OpenAPI document declares no string enum')
  const problems = listSkills().flatMap((skill) =>
    skill.files.flatMap((file) =>
      namedValues(file.text, enums)
        .filter(({ field, value }) => !enums.get(field).has(value))
        .map(({ field, value }) => `${relative(root, file.path)}: ${field} ${value} (the API has ${[...enums.get(field)].join(', ')})`),
    ),
  )
  assert.deepEqual([...new Set(problems)].sort(), [])
})

test('the value reader of these tests reads inline and table values of enum-only fields, and the check refuses a renamed value', () => {
  const document = {
    components: {
      schemas: {
        Protocol: { type: 'object', properties: { gradingMode: { $ref: '#/components/schemas/GradingMode' }, status: { type: 'string' } } },
        GradingMode: { type: 'string', enum: ['scripted', 'simulation_oracle'] },
        Job: { type: 'object', properties: { executionTargetType: { type: 'string', enum: ['robot', 'fleet'] }, status: { type: 'string', enum: ['done'] } } },
      },
    },
    paths: {},
  }
  const enums = enumsByProperty(document)
  assert.deepEqual([...enums.keys()].sort(), ['executionTargetType', 'gradingMode'])
  const text = [
    '| `gradingMode` | `scripted`, `simulator_oracle` | ... |',
    'Send `executionTargetType` `robot` or `fleet`, and `status` `anything`; `gradingMode` `null`.',
    '```json',
    '{"gradingMode": "simulator_oracle"}',
    '```',
  ].join('\n')
  const named = namedValues(text, enums)
  assert.deepEqual(named, [
    { field: 'executionTargetType', value: 'robot' },
    { field: 'executionTargetType', value: 'fleet' },
    { field: 'gradingMode', value: 'scripted' },
    { field: 'gradingMode', value: 'simulator_oracle' },
  ])
  assert.deepEqual(
    named.filter(({ field, value }) => !enums.get(field).has(value)),
    [{ field: 'gradingMode', value: 'simulator_oracle' }],
  )
})
