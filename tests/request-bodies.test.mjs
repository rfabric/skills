// The JSON request bodies the skills show against the API's OpenAPI document: an agent copies the example, so a field
// the API dropped is refused by a strict body (or silently ignored), and a field it now requires is missing from every
// call made from it. Node built-ins only.
import assert from 'node:assert/strict'
import { relative } from 'node:path'
import { test } from 'node:test'
import { listSkills, OPERATION_ID, openApiDocument, root } from './skills.mjs'

const FENCE = /^\s*(```|~~~)(\S*)/
// The key an example writes for the fields it leaves out: `{ "kind": "PromotionGatePolicy", "...": "the draft" }`.
const ELIDED = '...'

/**
 * Every ```json block of a Markdown text, with the operationIds that the last prose line before it names in code
 * spans: `{ operationIds, json }`. The line introducing a request shows its operation: "`training-runs.create`:".
 */
export function jsonExamples(text) {
  const examples = []
  let fence = null
  let body = []
  let intro = ''
  for (const line of text.split('\n')) {
    if (fence === null) {
      const open = FENCE.exec(line)
      if (open) {
        fence = { marker: open[1], language: open[2] }
        body = []
      } else if (line.trim() !== '') intro = line
      continue
    }
    if (line.trim().startsWith(fence.marker)) {
      if (fence.language === 'json') {
        const spans = [...intro.matchAll(/`([^`\n]+)`/g)].map(([, span]) => span)
        examples.push({ operationIds: spans.filter((span) => OPERATION_ID.test(span)), json: body.join('\n') })
      }
      fence = null
      intro = ''
      continue
    }
    body.push(line)
  }
  return examples
}

/** The JSON request body schema of every operation of an OpenAPI document, by operationId. */
export function requestBodies(document) {
  const bodies = new Map()
  for (const operations of Object.values(document.paths ?? {})) {
    for (const operation of Object.values(operations ?? {})) {
      const schema = operation?.requestBody?.content?.['application/json']?.schema
      if (operation?.operationId && schema) bodies.set(operation.operationId, schema)
    }
  }
  return bodies
}

/**
 * Where a JSON example departs from a request body schema: each key the schema does not declare (`files.0.partSize`)
 * and each required key the example leaves out (`missing crc32c`). An example of one item of the body (a row of a
 * list) is checked against the object schema in the body that declares all of its keys.
 */
export function bodyProblems(document, schema, example) {
  const resolve = (node) => (node?.$ref ? node.$ref.split('/').slice(1).reduce((at, key) => at?.[key], document) : node)
  // The keys an object schema declares (its own and those of its `allOf`, `oneOf` and `anyOf` parts), the keys it
  // requires, and whether it takes any key (a map, a free object, or a schema that declares no key).
  const shape = (node) => {
    const target = resolve(node)
    if (target === null || typeof target !== 'object') return { properties: new Map(), required: new Set(), open: true }
    const properties = new Map(Object.entries(target.properties ?? {}))
    const required = new Set(target.required ?? [])
    const extra = target.additionalProperties
    let open = extra === true || (extra !== null && typeof extra === 'object' && Object.keys(extra).length > 0)
    let objectParts = 0
    for (const key of ['allOf', 'oneOf', 'anyOf']) {
      for (const part of target[key] ?? []) {
        const inner = shape(part)
        const freeObject = inner.open && resolve(part)?.type === 'object'
        if (inner.properties.size > 0 || freeObject) objectParts++
        if (freeObject) open = true
        for (const [name, property] of inner.properties) if (!properties.has(name)) properties.set(name, property)
        if (key === 'allOf') for (const name of inner.required) required.add(name)
      }
    }
    if (properties.size === 0 && objectParts === 0) open = true
    return { properties, required, open }
  }
  const itemsOf = (node) => {
    const target = resolve(node)
    if (target?.items) return target.items
    for (const key of ['allOf', 'oneOf', 'anyOf']) {
      for (const part of target?.[key] ?? []) {
        const items = itemsOf(part)
        if (items) return items
      }
    }
    return null
  }
  const check = (value, node, path, problems) => {
    if (Array.isArray(value)) {
      const items = itemsOf(node)
      if (items) value.forEach((item, index) => check(item, items, `${path}${index}.`, problems))
      return problems
    }
    if (value === null || typeof value !== 'object') return problems
    const { properties, required, open } = shape(node)
    if (open) return problems
    for (const [key, child] of Object.entries(value)) {
      if (properties.has(key)) check(child, properties.get(key), `${path}${key}.`, problems)
      else if (key !== ELIDED) problems.push(`${path}${key}`)
    }
    // `"...": "the draft of step 2"` stands for keys the example leaves out on purpose.
    if (!(ELIDED in value)) for (const name of required) if (!(name in value)) problems.push(`missing ${path}${name}`)
    return problems
  }
  const atRoot = check(example, schema, '', [])
  if (atRoot.length === 0 || example === null || typeof example !== 'object' || Array.isArray(example)) return atRoot
  // An example of one item: the object schema inside the body that declares every key of the example.
  const seen = new Set()
  const candidates = []
  const walk = (node) => {
    const target = resolve(node)
    if (target === null || typeof target !== 'object' || seen.has(target)) return
    seen.add(target)
    if (target !== resolve(schema) && target.properties && Object.keys(example).every((key) => key in target.properties)) candidates.push(target)
    for (const value of Object.values(target)) walk(value)
  }
  walk(schema)
  for (const candidate of candidates) {
    if (check(example, candidate, '', []).length === 0) return []
  }
  return atRoot
}

const document = await openApiDocument()
const noDocument = document === null && 'no OpenAPI document: set RFABRIC_OPENAPI or RFABRIC_MCP_URL (README.md, Tests)'

test('every JSON request a skill shows sends only fields its operation takes, and every field it requires', { skip: noDocument }, () => {
  const bodies = requestBodies(document)
  assert.ok(bodies.size > 0, 'the OpenAPI document declares no JSON request body')
  const problems = listSkills().flatMap((skill) =>
    skill.files.flatMap((file) =>
      jsonExamples(file.text).flatMap(({ operationIds, json }) => {
        const named = [...new Set(operationIds.filter((operationId) => bodies.has(operationId)))]
        if (named.length !== 1) return []
        const where = `${relative(root, file.path)}: ${named[0]}`
        let example
        try {
          example = JSON.parse(json)
        } catch (error) {
          return [`${where}: the example is not JSON (${error.message})`]
        }
        return bodyProblems(document, bodies.get(named[0]), example).map((problem) => `${where}: ${problem}`)
      }),
    ),
  )
  assert.deepEqual(problems.sort(), [])
})

test('the request example reader of these tests ties a JSON block to its operation, and the check refuses a dropped and a missing field', () => {
  const text = [
    '`upload-sessions.create`, once per file:',
    '',
    '```json',
    '{ "fileName": "a.parquet", "partSizeBytes": 16777216 }',
    '```',
    '',
    'A row, each:',
    '```json',
    '{ "sourceId": "x" }',
    '```',
  ].join('\n')
  assert.deepEqual(jsonExamples(text), [
    { operationIds: ['upload-sessions.create'], json: '{ "fileName": "a.parquet", "partSizeBytes": 16777216 }' },
    { operationIds: [], json: '{ "sourceId": "x" }' },
  ])
  const document = {
    components: {
      schemas: {
        Create: {
          type: 'object',
          properties: {
            fileName: { type: 'string' },
            crc32c: { type: 'string' },
            rows: { type: 'array', items: { type: 'object', properties: { sourceId: { type: 'string' }, step: { type: 'integer' } }, required: ['sourceId'] } },
            config: { type: 'object', additionalProperties: {} },
          },
          required: ['fileName', 'crc32c'],
          additionalProperties: false,
        },
      },
    },
  }
  const schema = { $ref: '#/components/schemas/Create' }
  assert.deepEqual(bodyProblems(document, schema, JSON.parse(jsonExamples(text)[0].json)).sort(), ['missing crc32c', 'partSizeBytes'])
  assert.deepEqual(bodyProblems(document, schema, { fileName: 'a', crc32c: 'rth90Q==', config: { anything: 1 }, rows: [{ sourceId: 'x', mode: 'copy' }] }), ['rows.0.mode'])
  assert.deepEqual(bodyProblems(document, schema, { sourceId: 'x', step: 3 }), [])
  assert.deepEqual(bodyProblems(document, schema, { step: 3 }).sort(), ['missing crc32c', 'missing fileName', 'step'])
  assert.deepEqual(bodyProblems(document, schema, { fileName: 'a', '...': 'the rest' }), [])
})
