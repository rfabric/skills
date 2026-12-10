// The fixed layout of a workflow skill (README.md § Layout) against each SKILL.md: an agent and a reviewer look for
// the problems, the checks and the next skill in the same place in every skill; one that moved or went missing is
// read past. Node built-ins only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listSkills } from './skills.mjs'

// The skill every other skill builds on: it is no workflow and has its own layout.
const BASE_SKILL = 'rfabric-basics'
// The sections every workflow skill has, in this order. Decisions sits between Before you start and Steps when a
// workflow has forks; the CLI table, when there is one, is the last section. Other sections may sit between them.
const REQUIRED = ['At a glance', 'Before you start', 'Steps', 'Problems', 'Done when', 'Next']
const DECISIONS = 'Decisions'
const CLI = 'The rfabric CLI'

/** The `## ` headings of a Markdown text, outside fenced code blocks, in order. */
export function sections(text) {
  const prose = text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '')
  return [...prose.matchAll(/^## (.+?)\s*$/gm)].map(([, heading]) => heading)
}

/** What breaks the fixed layout in a list of section headings; empty when nothing does. */
export function layoutProblems(headings) {
  const problems = []
  const positions = REQUIRED.map((name) => headings.indexOf(name))
  REQUIRED.forEach((name, index) => {
    if (positions[index] === -1) problems.push(`no section ${name}`)
  })
  const present = positions.filter((position) => position !== -1)
  if (present.some((position, index) => index > 0 && position < present[index - 1])) problems.push(`sections out of order: ${REQUIRED.join(', ')}`)
  const decisions = headings.indexOf(DECISIONS)
  if (decisions !== -1 && !(decisions > headings.indexOf('Before you start') && decisions < headings.indexOf('Steps'))) {
    problems.push(`${DECISIONS} is not between Before you start and Steps`)
  }
  const cli = headings.indexOf(CLI)
  if (cli !== -1 && cli !== headings.length - 1) problems.push(`${CLI} is not the last section`)
  return problems
}

for (const skill of listSkills().filter((each) => each.directory !== BASE_SKILL)) {
  test(`${skill.directory}: sections in the fixed layout`, () => {
    assert.deepEqual(layoutProblems(sections(skill.text)), [])
  })
}

test('the layout reader of these tests takes headings outside code blocks, and the check refuses a missing, moved or misplaced section', () => {
  const text = ['# Title', '## At a glance', '```markdown', '## Not a section', '```', '## Before you start', '## Steps', '## Problems'].join('\n')
  assert.deepEqual(sections(text), ['At a glance', 'Before you start', 'Steps', 'Problems'])
  const good = ['At a glance', 'Before you start', 'Decisions', 'Steps', 'Extra', 'Problems', 'Done when', 'Next', 'The rfabric CLI']
  assert.deepEqual(layoutProblems(good), [])
  assert.deepEqual(layoutProblems(good.filter((name) => name !== 'Problems')), ['no section Problems'])
  assert.deepEqual(layoutProblems(['At a glance', 'Before you start', 'Steps', 'Done when', 'Problems', 'Next']), [
    'sections out of order: At a glance, Before you start, Steps, Problems, Done when, Next',
  ])
  assert.deepEqual(layoutProblems(['At a glance', 'Decisions', 'Before you start', 'Steps', 'Problems', 'Done when', 'Next']), [
    'Decisions is not between Before you start and Steps',
  ])
  assert.deepEqual(layoutProblems(['At a glance', 'Before you start', 'Steps', 'Problems', 'The rfabric CLI', 'Done when', 'Next']), [
    'The rfabric CLI is not the last section',
  ])
})
