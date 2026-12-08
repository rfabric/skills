// The rfabric.yaml examples of the skills against the JSON Schema of rfabric.yaml: an example
// that names a section, key or value the file no longer has sends the user's agent into a refused
// preview. Node built-ins only.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { listSkills } from './skills.mjs'

// The info string of a fenced rfabric.yaml example: ```yaml rfabric.yaml
const EXAMPLE_INFO = 'yaml rfabric.yaml'
const SCHEMA_PATH = '/api/definition-directories/schema.json'

/**
 * The JSON Schema of rfabric.yaml: the file RFABRIC_FILE_SCHEMA names, else the one the deployment of
 * RFABRIC_MCP_URL serves (public, no token). Null when neither is set.
 */
async function fileSchema() {
  const file = process.env.RFABRIC_FILE_SCHEMA
  if (file) return JSON.parse(readFileSync(file, 'utf8'))
  const mcpUrl = process.env.RFABRIC_MCP_URL
  if (!mcpUrl) return null
  const url = new URL(SCHEMA_PATH, mcpUrl)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status} ${await response.text()}`)
  return response.json()
}

/** Every fenced YAML block of a Markdown text: `{ info, line, lines }`, `line` the 1-based line of its first content line. */
export function yamlBlocks(text) {
  const blocks = []
  const lines = text.split('\n')
  for (let index = 0; index < lines.length; index++) {
    const open = /^(```|~~~)\s*(yaml\b.*)$/.exec(lines[index])
    if (open === null) continue
    const body = []
    let end = index + 1
    while (end < lines.length && !lines[end].startsWith(open[1])) body.push(lines[end++])
    blocks.push({ info: open[2].trim(), line: index + 2, lines: body })
    index = end
  }
  return blocks
}

/** A line without its trailing comment: a `#` after whitespace, outside quotes. */
function withoutComment(line) {
  let quote = null
  for (let index = 0; index < line.length; index++) {
    const char = line[index]
    if (quote !== null) {
      if (char === quote) quote = null
    } else if (char === '"' || char === "'") quote = char
    else if (char === '#' && (index === 0 || /\s/.test(line[index - 1]))) return line.slice(0, index)
  }
  return line
}

/** The top-level parts of a flow collection's inside, split at commas outside nested brackets and quotes. */
function flowParts(inside) {
  const parts = []
  let depth = 0
  let quote = null
  let start = 0
  for (let index = 0; index < inside.length; index++) {
    const char = inside[index]
    if (quote !== null) {
      if (char === quote) quote = null
    } else if (char === '"' || char === "'") quote = char
    else if (char === '{' || char === '[') depth++
    else if (char === '}' || char === ']') depth--
    else if (char === ',' && depth === 0) {
      parts.push(inside.slice(start, index).trim())
      start = index + 1
    }
  }
  parts.push(inside.slice(start).trim())
  return parts.filter((part) => part !== '')
}

const MAPPING = /^([A-Za-z0-9_][\w.@/-]*):(?:\s+(.*)|)$/

/** The entries a YAML value states at `path`: the key itself for a collection or an empty value, its keys, items and scalars. */
function valueEntries(path, value, line) {
  const text = value.trim()
  if (text.startsWith('{') && text.endsWith('}')) {
    return [
      { path, line },
      ...flowParts(text.slice(1, -1)).flatMap((part) => {
        const pair = /^([^:\s]+):\s*(.*)$/.exec(part)
        return pair === null ? [] : valueEntries([...path, pair[1]], pair[2], line)
      }),
    ]
  }
  if (text.startsWith('[') && text.endsWith(']')) {
    return [{ path, line }, ...flowParts(text.slice(1, -1)).flatMap((part) => valueEntries([...path, '[]'], part, line))]
  }
  return text === '' ? [{ path, line }] : [{ path, value: text.replace(/^(["'])(.*)\1$/, '$2'), line }]
}

/**
 * The keys and scalar values of a block-style YAML document as paths from the root: each mapping key
 * (`['policy', 'put-away', 'build']`) and each scalar with its `value`; a list item is the segment `[]`.
 * Enough YAML for the examples: block mappings and lists, flow mappings and lists, comments.
 */
export function yamlEntries(lines, firstLine = 1) {
  const entries = []
  const stack = [] // { indent, path }
  lines.forEach((raw, offset) => {
    const line = firstLine + offset
    const text = withoutComment(raw).replace(/\s+$/, '')
    if (text.trim() === '') return
    let indent = text.length - text.trimStart().length
    let content = text.trimStart()
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop()
    let parent = stack.length === 0 ? [] : stack[stack.length - 1].path
    while (content.startsWith('- ') || content === '-') {
      parent = [...parent, '[]']
      stack.push({ indent, path: parent })
      content = content.slice(2).trimStart()
      indent += 2
    }
    const mapping = MAPPING.exec(content)
    if (mapping === null) {
      entries.push(...valueEntries(parent, content, line))
      return
    }
    const path = [...parent, mapping[1]]
    const value = mapping[2] ?? ''
    entries.push(...valueEntries(path, value, line))
    if (value === '') stack.push({ indent, path })
  })
  return entries
}

/** The schemas a schema stands for: `$ref` resolved, `anyOf`, `oneOf` and `allOf` flattened. */
function branches(schema, root) {
  if (schema === true || schema === undefined) return [{}]
  if (schema === false) return []
  if (typeof schema.$ref === 'string') {
    const target = schema.$ref.replace(/^#\//, '').split('/').reduce((node, key) => node?.[key], root)
    assert.ok(target !== undefined, `unresolved $ref ${schema.$ref}`)
    return branches(target, root)
  }
  const combined = [...(schema.anyOf ?? []), ...(schema.oneOf ?? []), ...(schema.allOf ?? [])]
  return combined.length > 0 ? combined.flatMap((branch) => branches(branch, root)) : [schema]
}

/** A schema that constrains nothing: every key and value under it is allowed. */
function isOpen(schema) {
  return !['type', 'properties', 'additionalProperties', 'items', 'prefixItems', 'enum', 'const', 'pattern'].some((keyword) => keyword in schema)
}

/** The schemas `key` (a mapping key, or `[]` for a list item) may have under any of `schemas`. */
function childSchemas(schemas, key, root) {
  return schemas.flatMap((schema) => {
    if (isOpen(schema)) return [{}]
    if (key === '[]') return [...(schema.prefixItems ?? []), ...(schema.items === undefined ? [] : [schema.items])].flatMap((item) => branches(item, root))
    if (schema.properties !== undefined && key in schema.properties) return branches(schema.properties[key], root)
    if (schema.additionalProperties === undefined && schema.properties === undefined && (schema.type === 'object' || schema.propertyNames !== undefined)) return [{}]
    if (typeof schema.additionalProperties === 'object' || schema.additionalProperties === true) return branches(schema.additionalProperties, root)
    return []
  })
}

/** Why an entry breaks the schema, or null when it does not. */
export function schemaProblem(entry, schema) {
  let schemas = branches(schema, schema)
  for (const [depth, key] of entry.path.entries()) {
    schemas = childSchemas(schemas, key, schema)
    if (schemas.length === 0) return `${entry.path.slice(0, depth + 1).join('.')} is not a key rfabric.yaml has there`
  }
  if (entry.value === undefined || schemas.some(isOpen)) return null
  const allowed = schemas.map((candidate) => (candidate.const !== undefined ? [candidate.const] : candidate.enum))
  if (allowed.some((values) => values === undefined)) return null
  const values = allowed.flat().map(String)
  return values.includes(entry.value) ? null : `${entry.path.join('.')}: ${entry.value} is not one of ${values.join(', ')}`
}

const examples = listSkills().flatMap((skill) =>
  skill.files.flatMap((file) => yamlBlocks(file.text).map((block) => ({ ...block, file: `skills/${skill.directory}/${file.name}` }))),
)
const schema = await fileSchema()
const noSchema = schema === null && 'no JSON Schema of rfabric.yaml: set RFABRIC_MCP_URL (README.md, Tests) or RFABRIC_FILE_SCHEMA'

test('the skills hold rfabric.yaml examples', () => {
  assert.ok(examples.some((block) => block.info === EXAMPLE_INFO), `no fenced block with the info string ${EXAMPLE_INFO}`)
})

test('every rfabric.yaml example uses only the sections, keys and values rfabric.yaml has', { skip: noSchema }, () => {
  const problems = examples
    .filter((block) => block.info === EXAMPLE_INFO)
    .flatMap((block) =>
      yamlEntries(block.lines, block.line).flatMap((entry) => {
        const problem = schemaProblem(entry, schema)
        return problem === null ? [] : [`${block.file}:${entry.line}: ${problem}`]
      }),
    )
  assert.deepEqual(problems, [])
})

test(`a YAML block with a section of rfabric.yaml is marked ${EXAMPLE_INFO}, so it is checked`, { skip: noSchema }, () => {
  const sections = new Set(Object.keys(schema.properties ?? {}))
  assert.ok(sections.size > 0, 'the JSON Schema of rfabric.yaml lists no section')
  const unmarked = examples
    .filter((block) => block.info !== EXAMPLE_INFO)
    .filter((block) => yamlEntries(block.lines, block.line).some((entry) => entry.path.length === 1 && sections.has(entry.path[0])))
    .map((block) => `${block.file}:${block.line}`)
  assert.deepEqual(unmarked, [])
})

test('the YAML reader of these tests finds keys, list items and flow values, and the schema walk refuses an unknown key and value', () => {
  const entries = yamlEntries(
    ['policy:', '  put-away:', '    build: ./policy   # a comment', '    evaluations: [put-away]', 'evaluations:', '  e:', '    graded: person', '    gates:', '      - success rate >= 90%', '    observers:', '      a: {kind: distance, between: [box, "shelf # 2"]}'],
    1,
  )
  const paths = entries.map((entry) => entry.path.join('.') + (entry.value === undefined ? '' : `=${entry.value}`))
  assert.deepEqual(paths, [
    'policy',
    'policy.put-away',
    'policy.put-away.build=./policy',
    'policy.put-away.evaluations',
    'policy.put-away.evaluations.[]=put-away',
    'evaluations',
    'evaluations.e',
    'evaluations.e.graded=person',
    'evaluations.e.gates',
    'evaluations.e.gates.[]=success rate >= 90%',
    'evaluations.e.observers',
    'evaluations.e.observers.a',
    'evaluations.e.observers.a.kind=distance',
    'evaluations.e.observers.a.between',
    'evaluations.e.observers.a.between.[]=box',
    'evaluations.e.observers.a.between.[]=shelf # 2',
  ])

  const sample = {
    type: 'object',
    additionalProperties: false,
    properties: {
      policy: { anyOf: [{ type: 'string' }, { type: 'object', additionalProperties: { $ref: '#/$defs/Policy' } }] },
    },
    $defs: {
      Policy: {
        type: 'object',
        additionalProperties: false,
        properties: { build: { type: 'string' }, config: {}, mode: { type: 'string', enum: ['a', 'b'] } },
      },
    },
  }
  assert.equal(schemaProblem({ path: ['policy', 'x', 'build'], value: './p' }, sample), null)
  assert.equal(schemaProblem({ path: ['policy', 'x', 'config', 'anything', 'below'], value: '1' }, sample), null)
  assert.equal(schemaProblem({ path: ['policy', 'x', 'mode'], value: 'b' }, sample), null)
  assert.equal(schemaProblem({ path: ['models'] }, sample), 'models is not a key rfabric.yaml has there')
  assert.equal(schemaProblem({ path: ['policy', 'x', 'model'] }, sample), 'policy.x.model is not a key rfabric.yaml has there')
  assert.equal(schemaProblem({ path: ['policy', 'x', 'mode'], value: 'c' }, sample), 'policy.x.mode: c is not one of a, b')
})
