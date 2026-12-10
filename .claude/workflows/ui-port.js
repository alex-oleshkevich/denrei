export const meta = {
  name: 'ui-port',
  description: 'Port a feature\'s prototype components into Storybook: survey, port by dependency wave, fidelity review, verify',
  whenToUse: 'First step of any UI feature: args {feature: "members settings", issue: "DEN-1", hint?: "prototype paths or screens"}',
  phases: [
    { title: 'Survey', detail: 'map prototype components to Denrei files' },
    { title: 'Port', detail: 'one builder per component, by dependency wave' },
    { title: 'Review', detail: 'fresh fidelity + slop review per component' },
    { title: 'Verify', detail: 'ui-lint, ui-typecheck, ui-test' },
  ],
}

const PROTOTYPE = '../tasktracker/ui'
const RULES = `Load the skills port-component, write-stories and code-style. Port, never write fresh:
keep the prototype's look, structure and copy, trimmed to what Denrei needs now. shadcn files in
ui/src/components/ui are frozen. Props typed as <Component>Props. Tokens only, color-coded meaning
per docs/ui/design/color-and-theming.md 3.3 always beside text or an icon. If the spec contradicts the
repo, stop and say so in your result. components/ui and components/app are a reusable library: no
Denrei domain words, data, API calls or routes there; domain composition goes in features/<name>.
No comments except a one-line fact the code cannot show. Use just, never pnpm. Never stage or commit.`

const SURVEY = {
  type: 'object',
  properties: {
    components: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          prototype_file: { type: 'string', description: 'path:line in the prototype, or "" when custom' },
          target_file: { type: 'string', description: 'path under ui/src' },
          kind: { type: 'string', enum: ['port', 'custom', 'exists'] },
          depends_on: { type: 'array', items: { type: 'string' }, description: 'names of other listed components' },
          interactive: { type: 'boolean', description: 'typing, clicking or opening something: needs a Perf story' },
          notes: { type: 'string' },
        },
        required: ['name', 'prototype_file', 'target_file', 'kind', 'depends_on', 'interactive', 'notes'],
      },
    },
  },
  required: ['components'],
}

const FINDINGS = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          file: { type: 'string' },
          line: { type: 'number' },
          kind: { type: 'string', enum: ['fidelity', 'slop', 'bug', 'a11y', 'perf', 'spec'] },
          blocking: { type: 'boolean' },
          fix: { type: 'string' },
        },
        required: ['file', 'line', 'kind', 'blocking', 'fix'],
      },
    },
  },
  required: ['findings'],
}

const CHECK = {
  type: 'object',
  properties: {
    passed: { type: 'boolean' },
    failures: { type: 'array', items: { type: 'string' }, description: 'one line each: command, file, error' },
  },
  required: ['passed', 'failures'],
}

phase('Survey')
const survey = await agent(
  `Survey the prototype at ${PROTOTYPE} for every component the Denrei feature "${args.feature}" needs
(issue ${args.issue}; read it with \`issue_get\`). ${args.hint ? `Start from: ${args.hint}.` : ''}
Use the codebase-memory graph project home-alex-projects-tasktracker first, rg second. For each piece:
its prototype file:line, the Denrei target file, and kind: "exists" when ui/src already has it (search
ui/src first), "port" when the prototype has it, "custom" when it has none. List dependencies between
the listed pieces. Do not write code.`,
  { schema: SURVEY, model: 'sonnet', effort: 'medium' },
)

const all = survey.components
const custom = all.filter((c) => c.kind === 'custom')
const toPort = all.filter((c) => c.kind === 'port')

if (custom.length) {
  log(`Not ported, no prototype source (needs the user): ${custom.map((c) => c.name).join(', ')}`)
}

const names = new Set(toPort.map((c) => c.name))
const depth = {}
const depthOf = (c) => {
  if (depth[c.name] !== undefined) return depth[c.name]
  depth[c.name] = 0
  const deps = c.depends_on.filter((n) => names.has(n)).map((n) => toPort.find((p) => p.name === n))
  depth[c.name] = deps.length ? 1 + Math.max(...deps.map(depthOf)) : 0
  return depth[c.name]
}
toPort.forEach(depthOf)
const waves = []
toPort.forEach((c) => (waves[depth[c.name]] ??= []).push(c))

const port = (c) =>
  agent(
    `Port ${c.prototype_file} (prototype ${PROTOTYPE}) to ${c.target_file} for the feature "${args.feature}".
${RULES}
Write a story file beside it with an explicit title under Primitives/<Name>, Layout/<Name>, Components/<Name>,
Blocks/<Area>/<Name> or Pages/<Area>/<Page> (AGENTS.md; a dialog sits beside its component or block), and realistic sample data covering every state (empty, loading, error,
long content, light and dark). ${c.interactive ? 'It is interactive: add a Perf story tagged ["perf", "!dev"] using ui/src/test/perf.ts.' : ''}
Create only your own files; put sample data in your story file. Notes: ${c.notes}
Return: files written, and anything you could not port.`,
    { label: `port:${c.name}`, phase: 'Port', model: 'sonnet', effort: 'medium' },
  )

const review = (c) =>
  agent(
    `Fresh review of ${c.target_file} and its story, ported from ${PROTOTYPE}/${c.prototype_file.split(':')[0]}.
Diff each against its prototype twin. Flag: fidelity drift (look, structure, copy), slop (anything new the
prototype lacks, anything kept with no caller), bugs, a11y, untyped props, raw colors, missing states.
Blocking = wrong behavior, fidelity drift or a rule broken; taste is not blocking. Do not edit.`,
    { label: `review:${c.name}`, phase: 'Review', schema: FINDINGS, model: 'opus', effort: 'high' },
  )

const fix = (c, findings) =>
  agent(
    `Fix these review findings in ${c.target_file} and its story, nothing else:
${findings.map((f) => `- ${f.file}:${f.line} [${f.kind}] ${f.fix}`).join('\n')}
${RULES}`,
    { label: `fix:${c.name}`, phase: 'Review', model: 'sonnet', effort: 'medium' },
  )

const results = []
for (const [index, wave] of waves.entries()) {
  log(`Wave ${index + 1}/${waves.length}: ${wave.map((c) => c.name).join(', ')}`)
  const done = await pipeline(
    wave,
    (c) => port(c),
    (_, c) => review(c),
    async (r, c) => {
      const blocking = (r?.findings ?? []).filter((f) => f.blocking)
      if (blocking.length) await fix(c, blocking)
      return { name: c.name, file: c.target_file, fixed: blocking.length, open: (r?.findings ?? []).filter((f) => !f.blocking) }
    },
  )
  results.push(...done.filter(Boolean))
}

phase('Verify')
let check = await agent(
  'Run `just ui-lint`, `just ui-typecheck`, `just ui-test` in /home/alex/projects/denrei. Report each failure as one line. Do not fix anything.',
  { schema: CHECK, model: 'haiku', effort: 'low' },
)
if (!check.passed) {
  await agent(
    `Fix these UI check failures, touching only files this feature added:\n${check.failures.join('\n')}\n${RULES}`,
    { label: 'fix:verify', phase: 'Verify', model: 'sonnet', effort: 'medium' },
  )
  check = await agent(
    'Run `just ui-lint`, `just ui-typecheck`, `just ui-test`. Report each failure as one line. Do not fix anything.',
    { label: 'recheck', phase: 'Verify', schema: CHECK, model: 'haiku', effort: 'low' },
  )
}

return {
  ported: results,
  exists: all.filter((c) => c.kind === 'exists').map((c) => c.name),
  custom: custom.map((c) => ({ name: c.name, target: c.target_file, notes: c.notes })),
  verify: check,
}
