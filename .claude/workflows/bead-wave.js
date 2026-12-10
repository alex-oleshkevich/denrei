export const meta = {
  name: 'bead-wave',
  description: 'Build cleanly separable beads in parallel: build, fresh review against the bead\'s criteria, one fix round, verify',
  whenToUse: 'Beads with settled specs and acceptance criteria that touch different files. args {beads: ["dn-a", "dn-b"], verify: "just fmt-check lint test"}',
  phases: [
    { title: 'Build', detail: 'one builder per bead' },
    { title: 'Review', detail: 'fresh reviewer per bead, criteria table' },
    { title: 'Fix', detail: 'one round, blocking findings only' },
    { title: 'Verify', detail: 'the narrowest command that proves the wave' },
  ],
}

const RULES = `Follow AGENTS.md. If the bead contradicts the repo, stop and report the contradiction: the
spec is more likely wrong than you. Never read .env. Use just, never raw cargo or pnpm. Never stage or commit.`

const REVIEW = {
  type: 'object',
  properties: {
    criteria: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          met: { type: 'boolean' },
          evidence: { type: 'string', description: 'test name, file:line or command output' },
        },
        required: ['id', 'met', 'evidence'],
      },
    },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          file: { type: 'string' },
          line: { type: 'number' },
          blocking: { type: 'boolean' },
          spec_defect: { type: 'boolean', description: 'the bead is wrong, not the code' },
          fix: { type: 'string' },
        },
        required: ['file', 'line', 'blocking', 'spec_defect', 'fix'],
      },
    },
  },
  required: ['criteria', 'findings'],
}

const CHECK = {
  type: 'object',
  properties: {
    passed: { type: 'boolean' },
    failures: { type: 'array', items: { type: 'string' } },
  },
  required: ['passed', 'failures'],
}

const build = (bead) =>
  agent(
    `Implement bead ${bead}: read it with \`issue_get\` (${bead}); its description, notes and acceptance criteria are the
spec. ${RULES} Write the tests the criteria name. Run \`${args.verify}\` before you finish.
Return: files changed, per criterion the test that proves it, and any deviation.`,
    { label: `build:${bead}`, phase: 'Build', model: 'sonnet', effort: 'medium' },
  )

const review = (bead, report) =>
  agent(
    `Fresh adversarial review of bead ${bead} (\`issue_get\`). The builder claims:\n${report}\n
Do not trust the claim: read \`git diff HEAD\` for the files it names. For every acceptance criterion give
met or not met with evidence. Hunt for requirements with no implementation, security gaps at every
boundary, slop (code with no caller, speculative branches) and spec defects. Do not edit.`,
    { label: `review:${bead}`, phase: 'Review', schema: REVIEW, model: 'opus', effort: 'high' },
  )

const fix = (bead, blocking) =>
  agent(
    `Fix these blocking review findings for bead ${bead}, nothing else:
${blocking.map((f) => `- ${f.file}:${f.line} ${f.fix}`).join('\n')}
${RULES} Run \`${args.verify}\` before you finish.`,
    { label: `fix:${bead}`, phase: 'Fix', model: 'sonnet', effort: 'medium' },
  )

const results = await pipeline(
  args.beads,
  (bead) => build(bead),
  (report, bead) => review(bead, report),
  async (verdict, bead) => {
    const blocking = (verdict?.findings ?? []).filter((f) => f.blocking && !f.spec_defect)
    if (blocking.length) await fix(bead, blocking)
    return {
      bead,
      unmet: (verdict?.criteria ?? []).filter((c) => !c.met),
      fixed: blocking.length,
      spec_defects: (verdict?.findings ?? []).filter((f) => f.spec_defect),
      open: (verdict?.findings ?? []).filter((f) => !f.blocking),
    }
  },
)

phase('Verify')
const check = await agent(
  `Run \`${args.verify}\` in /home/alex/projects/denrei. Report each failure as one line. Do not fix anything.`,
  { schema: CHECK, model: 'haiku', effort: 'low' },
)

return { beads: results.filter(Boolean), verify: check }
