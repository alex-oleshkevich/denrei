import preview from "../.storybook/preview"
import { DocumentEditor } from "./DocumentEditor"
import { RemoteCarets, type SampleCaret } from "./test/remote-carets"
import { resolveSampleFile, uploadSampleFile } from "./test/sample-files"

const DOC = `## Rollout plan

The payments team ships the new checkout on Monday, after the freeze ends and support has the release notes.

- Tag the release commit
- Roll out to ten percent of the workspaces

| Step | Owner |
| --- | --- |
| Smoke test | Ana |
| Rollback | Ben |

\`\`\`sh
just deploy-dev --canary
\`\`\`

Watch the error rate for an hour before the next step.`

const ana = { name: "Ana Kim", hue: "indigo" } as const
const ben = { name: "Ben Ito", hue: "orange" } as const
const sara = { name: "Sara Lind", hue: "purple" } as const
const longName = { name: "Maximiliana Alexandrova-Featherstonehaugh", hue: "pink" } as const

const IN_PARAGRAPH: SampleCaret[] = [{ person: ana, at: "new check" }]
const IN_HEADING: SampleCaret[] = [{ person: ben, at: "Rollout" }]
const IN_LIST: SampleCaret[] = [{ person: sara, at: "release com" }]
const IN_TABLE: SampleCaret[] = [{ person: ana, at: "Smoke" }]
const IN_CODE: SampleCaret[] = [{ person: ben, at: "deploy-dev" }]
const ONE_WORD: SampleCaret[] = [
    { person: ana, at: "Wat" },
    { person: ben, at: "Watch" },
]
const SELECTION: SampleCaret[] = [{ person: sara, at: "Roll out to ten", selects: "support has" }]
const LONG_NAME: SampleCaret[] = [{ person: longName, at: "freeze" }]
const ALL: SampleCaret[] = [
    { person: ben, at: "Rollout" },
    { person: ana, at: "new check" },
    { person: sara, at: "ten percent", selects: "release commit" },
    { person: { name: "Lea Novak", hue: "teal" }, at: "Smoke" },
    { person: { name: "Omar Haddad", hue: "red" }, at: "--canary" },
]

const withCarets = (carets: readonly SampleCaret[]) => ({
    render: (args: Parameters<typeof DocumentEditor>[0]) => (
        <RemoteCarets carets={carets}>
            <DocumentEditor {...args} />
        </RemoteCarets>
    ),
})

const meta = preview.meta({
    component: DocumentEditor,
    title: "Components/Remote caret",
    args: {
        value: DOC,
        "aria-label": "Page body",
        upload: uploadSampleFile,
        resolveFile: resolveSampleFile,
    },
    decorators: [
        (Story) => (
            <div className="max-w-2xl">
                <Story />
            </div>
        ),
    ],
})

export const Gallery = meta.story(withCarets(ALL))

export const Paragraph = meta.story(withCarets(IN_PARAGRAPH))

export const HeadingAtFirstLine = meta.story({ ...withCarets(IN_HEADING), name: "Heading at the first line" })

export const ListItem = meta.story({ ...withCarets(IN_LIST), name: "List item" })

export const TableCell = meta.story({ ...withCarets(IN_TABLE), name: "Table cell" })

export const CodeBlock = meta.story({ ...withCarets(IN_CODE), name: "Code block" })

export const TwoPeopleInOneWord = meta.story({ ...withCarets(ONE_WORD), name: "Two people in one word" })

export const SelectionOverBlocks = meta.story({ ...withCarets(SELECTION), name: "Selection over blocks" })

export const RightEdge = meta.story({
    ...withCarets([{ person: ana, at: "an hour before" }]),
    name: "Right edge",
    decorators: [
        (Story) => (
            <div className="w-72">
                <Story />
            </div>
        ),
    ],
})

export const LongName = meta.story({ ...withCarets(LONG_NAME), name: "Long name" })
