// The operations the skills name against the access the API documents for them: an operation only the platform
// operator may run sends the user's agent into a 403 on a step no customer can take. Node built-ins only.
import assert from 'node:assert/strict'
import { relative } from 'node:path'
import { test } from 'node:test'
import { openApiDocument, operationReferences, root } from './skills.mjs'

// How the API documents an operation reserved to the platform operator: in its description, or as its 403 answer.
const OPERATOR_DESCRIPTION = /Requires the platform operator(?! or)|Platform operator only|Requires the superadmin role/
const OPERATOR_FORBIDDEN = /^The (?:actor|caller) is not (?:a superadmin|the platform operator)\b/

/** The operationIds of an OpenAPI document that only the platform operator may run. */
export function operatorOnlyOperations(document) {
  const operations = new Set()
  for (const pathItem of Object.values(document.paths ?? {})) {
    for (const operation of Object.values(pathItem ?? {})) {
      if (typeof operation?.operationId !== 'string') continue
      const forbidden = operation.responses?.['403']?.description ?? ''
      if (OPERATOR_DESCRIPTION.test(operation.description ?? '') || OPERATOR_FORBIDDEN.test(forbidden)) operations.add(operation.operationId)
    }
  }
  return operations
}

const document = await openApiDocument()
const noDocument = document === null && 'no OpenAPI document: set RFABRIC_OPENAPI or RFABRIC_MCP_URL (README.md, Tests)'

test('no skill names an operation only the platform operator may run', { skip: noDocument }, () => {
  const operatorOnly = operatorOnlyOperations(document)
  assert.ok(operatorOnly.size > 0, 'the OpenAPI document reserves no operation to the platform operator')
  const problems = operationReferences()
    .filter(({ operationId }) => operatorOnly.has(operationId))
    .map(({ operationId, file }) => `${relative(root, file)}: ${operationId}`)
  assert.deepEqual([...new Set(problems)].sort(), [])
})

test('the access reader of these tests finds operations reserved to the platform operator, and only those', () => {
  const operation = (operationId, description, forbidden) => ({
    operationId,
    description,
    responses: forbidden === undefined ? {} : { 403: { description: forbidden } },
  })
  const document = {
    paths: {
      '/a': { post: operation('billing.quota-lifts', 'Grants a lift. Requires the platform operator. Side effects: ...', 'The actor is not a superadmin') },
      '/b': { get: operation('billing.list-overview-by-billing-account', 'Returns a page. Platform operator only. Read-only.') },
      '/c': { post: operation('invoices.create', 'Creates a Invoice.', 'The actor is not the platform operator, or the invoice belongs to another billing account') },
      '/d': { get: operation('billing.margin-report', 'Compares costs. Requires the superadmin role.') },
      '/e': { post: operation('billing.disputes', 'Requires an owner or admin of the billing account (`billing:administer`) or the platform operator.', 'The actor is neither an owner or admin nor the platform operator') },
      '/f': { get: operation('billing.overview-by-organization', "The caller's own organization (any for the platform operator).", "The organization is not the caller's") },
      '/g': { post: operation('billing-jobs.run', 'Runs a job.', 'The caller is not the platform operator') },
    },
  }
  assert.deepEqual([...operatorOnlyOperations(document)].sort(), [
    'billing-jobs.run',
    'billing.list-overview-by-billing-account',
    'billing.margin-report',
    'billing.quota-lifts',
    'invoices.create',
  ])
})
