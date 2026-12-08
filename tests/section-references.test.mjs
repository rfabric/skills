// A skill sends the agent to a part of another skill as (`<skill>`, <Section>) or (`<skill>`, step <n>). A section
// that was renamed, moved or never written leaves the agent without the rule it was sent for. Node built-ins only.
import assert from 'node:assert/strict'
import { relative } from 'node:path'
import { test } from 'node:test'
import { listSkills, root } from './skills.mjs'

// (`compute-setup`, Container registry access): a section name starts with a capital letter.
const NAMED = /\(`([a-z][a-z0-9-]*)`, ([A-Z][^()`]*?)\)/g
// (`training-run`, step 4): a numbered step of that skill's SKILL.md.
const STEP = /\(`([a-z][a-z0-9-]*)`, step (\d+)\)/g

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Whether a skill has a part named `name`: a heading (`## Name`, `### 3. Name`), a bold label (`**Name.**`), or a
 * line that starts with the name as its label (`HTTP endpoint (one credential per endpoint ...):`).
 */
export function hasSection(skill, name) {
  const heading = new RegExp(`^#{2,4} (?:\\d+\\. )?${escape(name)}\\s*$|\\*\\*${escape(name)}[.:]?\\*\\*|^${escape(name)}[ :(]`, 'm')
  return skill.files.some((file) => heading.test(file.text))
}

/** Whether a skill's SKILL.md has the numbered step `### <n>. ...`. */
export function hasStep(skill, number) {
  return new RegExp(`^### ${number}\\. `, 'm').test(skill.text)
}

/** Every reference of a Markdown text to a part of a skill in `skills` (a Map directory -> skill) that the skill lacks. */
export function brokenReferences(text, skills) {
  const broken = []
  for (const [, name, section] of text.matchAll(NAMED)) {
    const target = skills.get(name)
    if (target !== undefined && !hasSection(target, section.trim())) broken.push(`(\`${name}\`, ${section.trim()})`)
  }
  for (const [, name, number] of text.matchAll(STEP)) {
    const target = skills.get(name)
    if (target !== undefined && !hasStep(target, number)) broken.push(`(\`${name}\`, step ${number})`)
  }
  return broken
}

test('every section and step a skill points to in another skill exists there', () => {
  const skills = listSkills()
  const byName = new Map(skills.map((skill) => [skill.directory, skill]))
  const broken = skills.flatMap((skill) =>
    skill.files.flatMap((file) => brokenReferences(file.text, byName).map((reference) => `${relative(root, file.path)}: ${reference}`)),
  )
  assert.deepEqual([...new Set(broken)].sort(), [])
})

test('the reference reader of these tests resolves headings, bold labels, line labels and steps, and refuses a missing one', () => {
  const target = {
    directory: 'compute-setup',
    text: '# Compute\n\n## Container registry access\n\n### 4. Check the grant\n',
    files: [{ text: '# Compute\n\n## Container registry access\n\n**Private images on a self-hosted pool.** ...\n\nHTTP endpoint (one per server):\n\n### 4. Check the grant\n' }],
  }
  const skills = new Map([['compute-setup', target]])
  const text = [
    '(`compute-setup`, Container registry access)',
    '(`compute-setup`, Private images on a self-hosted pool)',
    '(`compute-setup`, HTTP endpoint)',
    '(`compute-setup`, step 4)',
    '(`compute-setup`, Private images on self-hosted pools)',
    '(`compute-setup`, step 7)',
    '(`unknown-skill`, Anything)',
    '(`compute-setup`, its experiment tracker file)',
  ].join('\n')
  assert.deepEqual(brokenReferences(text, skills), ['(`compute-setup`, Private images on self-hosted pools)', '(`compute-setup`, step 7)'])
})
