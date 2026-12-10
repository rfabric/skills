// The event types and selectors the skills give a webhook subscription against rFabric's event catalog: a type the
// platform renamed or never published leaves the user's subscription selecting nothing and their receiver waiting for
// events that never come. Node built-ins only.
import assert from 'node:assert/strict'
import { relative } from 'node:path'
import { test } from 'node:test'
import { listSkills, root } from './skills.mjs'

const CATALOG_PATH = '/api/event-catalog'

// An event type (`trainingRun.statusChanged`) or a family selector (`statement.*`).
const EVENT = /^[a-z][a-zA-Z]*\.(?:[a-z][a-zA-Z]*|\*)$/
// The request fields that take event types, inline (`eventType` `x`) or in JSON (`"eventTypes": ["x", "y"]`).
const FIELDS = 'eventType|eventTypes|eventSelectors'
const INLINE = new RegExp(`\`(?:${FIELDS})\` \`([^\`\\n]+)\``, 'g')
const JSON_VALUE = new RegExp(`"(?:${FIELDS})"\\s*:\\s*("[^"\\n]*"|\\[[^\\]\\n]*\\])`, 'g')
// Families named as such: family `statement.*`, families `evaluation.*` and `model.*`. A bare `x.*` span is no event
// family (`rsi.*` keys of an attributes object).
const FAMILIES = /famil(?:y|ies) ((?:`[a-z][a-zA-Z]*\.\*`(?:, and |, | and )?)+)/g

/** Every event type or selector a Markdown text gives an event field, and every event family it names as a family. */
export function eventsIn(text) {
  const named = [...text.matchAll(INLINE)].map(([, value]) => value)
  for (const [, value] of text.matchAll(JSON_VALUE)) named.push(...[...value.matchAll(/"([^"]+)"/g)].map(([, each]) => each))
  for (const [, list] of text.matchAll(FAMILIES)) named.push(...[...list.matchAll(/`([^`]+)`/g)].map(([, each]) => each))
  return [...new Set(named)].filter((value) => EVENT.test(value))
}

/** Why the catalog (its types) does not have an event type or selector, or null when it does. */
export function eventProblem(value, types) {
  if (value.endsWith('.*')) {
    const family = value.slice(0, -2)
    return [...types].some((type) => type.startsWith(`${family}.`)) ? null : `no event type of family ${family}`
  }
  return types.has(value) ? null : `no event type ${value}`
}

/** The event types of the catalog the deployment of RFABRIC_MCP_URL serves, with bearer RFABRIC_MCP_TOKEN; null when unset. */
async function eventTypes() {
  const mcpUrl = process.env.RFABRIC_MCP_URL
  const token = process.env.RFABRIC_MCP_TOKEN
  if (!mcpUrl || !token) return null
  const url = new URL(CATALOG_PATH, mcpUrl)
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } })
  if (!response.ok) throw new Error(`${url} answered ${response.status} ${await response.text()}`)
  const { data } = await response.json()
  if (!Array.isArray(data) || data.length === 0) throw new Error('the event catalog lists no event type')
  return new Set(data.map((entry) => entry.type))
}

const types = await eventTypes()
const noCatalog = types === null && 'no event catalog: set RFABRIC_MCP_URL and RFABRIC_MCP_TOKEN (README.md, Tests)'

test('every event type and family selector a skill names is in the event catalog', { skip: noCatalog }, () => {
  const problems = listSkills().flatMap((skill) =>
    skill.files.flatMap((file) =>
      eventsIn(file.text)
        .map((value) => eventProblem(value, types))
        .filter((problem) => problem !== null)
        .map((problem) => `${relative(root, file.path)}: ${problem}`),
    ),
  )
  assert.deepEqual([...new Set(problems)].sort(), [])
})

test('the event reader of these tests takes inline, JSON and family values, and the check refuses an unknown type and family', () => {
  const text = [
    'Send `eventType` `trainingRun.statusChanged`; families `evaluation.*` and `model.*`; the family `statement.*`; keys `rsi.*`.',
    '```bash',
    `rfabric api post /api/webhook-subscriptions --data '{"eventSelectors": ["trainingRun.*", "model.promoted"], "eventTypes":["statement.finalised"]}'`,
    '```',
  ].join('\n')
  assert.deepEqual(eventsIn(text).sort(), [
    'evaluation.*',
    'model.*',
    'model.promoted',
    'statement.*',
    'statement.finalised',
    'trainingRun.*',
    'trainingRun.statusChanged',
  ])
  const catalog = new Set(['trainingRun.statusChanged', 'statement.finalized'])
  assert.equal(eventProblem('trainingRun.statusChanged', catalog), null)
  assert.equal(eventProblem('statement.*', catalog), null)
  assert.equal(eventProblem('statement.finalised', catalog), 'no event type statement.finalised')
  assert.equal(eventProblem('budget.*', catalog), 'no event type of family budget')
})
