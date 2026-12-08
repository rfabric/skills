// The rfabric CLI commands the skills name against the CLI itself: a command the CLI renamed or
// never had sends the user's agent into "unknown command" or the help of its parent. Node built-ins only.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { after, test } from 'node:test'
import { promisify } from 'node:util'
import { listSkills, root } from './skills.mjs'

const run = promisify(execFile)

// A command word: the CLI's commands and subcommands are lowercase kebab-case. A flag, a placeholder
// (`<id>`), a quoted or `$` argument ends the command.
const WORD = /^[a-z][a-z0-9-]*$/
// `rfabric` where a shell command starts: at the start of a code span or line, after `$(`, `(`, a pipe or a list
// operator, a shell keyword or `sudo`, and after variable assignments (`RFABRIC_WORKSPACE=ws rfabric ...`). Prose in a
// code block ("the rfabric user") and longer names (`rfabric-basics`, `rfabric.yaml`, `rfabricd`) are no command.
const COMMAND = /(?:^|\$\(|[|;&(!]|\b(?:then|do|if|else|exec|sudo(?: -E)?)\b)[ \t]*(?:[A-Z_][A-Z0-9_]*=\S*[ \t]+)*rfabric[ \t]+([^\n`|;&)]*)/gm

/** The code of a Markdown text: its inline code spans and the lines of its fenced code blocks. */
export function codeOf(text) {
  const blocks = [...text.matchAll(/^(```|~~~)[^\n]*\n([\s\S]*?)^\1[^\n]*$/gm)].map(([, , body]) => body)
  const prose = text.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '')
  const spans = [...prose.matchAll(/`([^`\n]+)`/g)].map(([, span]) => span)
  return [...spans, ...blocks]
}

/** The command words of every `rfabric ...` call in a piece of code: `rfabric platform-image ls --kind policy` gives `platform-image ls`. */
export function commandsIn(code) {
  return [...code.matchAll(COMMAND)].flatMap(([, rest]) => {
    const words = []
    for (const token of rest.trim().split(/\s+/)) {
      if (!WORD.test(token)) break
      words.push(token)
    }
    return words.length === 0 ? [] : [words.join(' ')]
  })
}

/**
 * How the CLI resolves a command, from its `--help`: `path`, the command words it resolved (aliases as written in
 * `Use`), and `group`, whether that command has subcommands. Cobra answers the help of the deepest command it
 * found, so an unknown word shows as a word left over.
 */
export function resolved(help) {
  const lines = help.split('\n')
  const usage = lines
    .slice(lines.indexOf('Usage:') + 1)
    .filter((line) => line.startsWith('  rfabric'))
    .map((line) => line.trim())
  if (usage.length === 0) throw new Error(`no Usage: section in the help:\n${help}`)
  const path = usage[0]
    .split(' ')
    .slice(1)
    .filter((word) => WORD.test(word))
  return { path, group: usage.some((line) => line.endsWith('[command]')) }
}

/** Why the CLI does not have a command the skills name, or null when it does. */
export function unknownCommand(words, { path, group }) {
  if (path.length === 0) return `rfabric has no command ${words[0]}`
  const left = words.slice(path.length)
  if (group && left.length > 0) return `rfabric ${path.join(' ')} has no subcommand ${left[0]}`
  return null
}

const cli = process.env.RFABRIC_CLI
const noCli = !cli && 'no rfabric binary: set RFABRIC_CLI to the CLI to check against (README.md, Tests)'

// The commands the skills name, with the files naming each.
const commands = new Map()
for (const skill of listSkills()) {
  for (const file of skill.files) {
    for (const command of new Set(codeOf(file.text).flatMap(commandsIn))) {
      if (!commands.has(command)) commands.set(command, [])
      commands.get(command).push(relative(root, file.path))
    }
  }
}

// `--help` reads no configuration and calls no API; an empty home keeps the user's own out of it anyway.
const home = mkdtempSync(join(tmpdir(), 'rfabric-skills-cli-'))
after(() => rmSync(home, { recursive: true, force: true }))

test('every rfabric command a skill names is a command of the CLI', { skip: noCli }, async () => {
  assert.ok(commands.size > 0, 'the skills name no rfabric command')
  const env = { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: home, NO_COLOR: '1' }
  const problems = await Promise.all(
    [...commands].map(async ([command, files]) => {
      const words = command.split(' ')
      const { stdout } = await run(cli, [...words, '--help'], { env })
      const problem = unknownCommand(words, resolved(stdout))
      return problem === null ? [] : [`${problem}: rfabric ${command} in ${files.join(', ')}`]
    }),
  )
  assert.deepEqual(problems.flat().sort(), [])
})

test('the command reader of these tests takes the command words, and the check refuses an unknown command and subcommand', () => {
  const code = codeOf(
    [
      'Run `rfabric platform-image ls --kind policy`, read `rfabric-basics` and `rfabric.yaml`.',
      '```bash',
      'base=$(rfabric platform-image ls --kind "$1" --output json | jq -er .)',
      'sudo -u rfabric rfabricd doctor',
      '  RFABRIC_WORKSPACE=ws_1 rfabric run training <name>',
      'if rfabric auth configure-docker >&2 && training=$(build training); then',
      '  the rfabric user must be able to read it',
      '```',
    ].join('\n'),
  )
  assert.deepEqual(code.flatMap(commandsIn), ['platform-image ls', 'platform-image ls', 'run training', 'auth configure-docker'])

  const group = 'Manage platform-image resources.\n\nUsage:\n  rfabric platform-image [flags]\n  rfabric platform-image [command]\n'
  const leaf = 'List platform-image resources\n\nUsage:\n  rfabric platform-image ls [flags]\n\nAliases:\n  ls, list\n'
  const rootHelp = 'rFabric CLI\n\nUsage:\n  rfabric [flags]\n  rfabric [command]\n'
  const runHelp = 'Run one entry\n\nUsage:\n  rfabric run <section> <name> [flags]\n'
  assert.equal(unknownCommand(['platform-image', 'ls'], resolved(leaf)), null)
  assert.equal(unknownCommand(['run', 'training'], resolved(runHelp)), null)
  assert.equal(unknownCommand(['platform-images', 'ls'], resolved(rootHelp)), 'rfabric has no command platform-images')
  assert.equal(unknownCommand(['platform-image', 'list-all'], resolved(group)), 'rfabric platform-image has no subcommand list-all')
})
