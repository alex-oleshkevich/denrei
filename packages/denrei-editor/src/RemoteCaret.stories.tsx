import preview from "../.storybook/preview"
import EditorImpl from "./editor-impl"
import { RemoteCarets, type SampleCaret } from "./test/remote-carets"
import { resolveSampleFile, uploadSampleFile } from "./test/sample-files"
import type { DocumentEditorProps } from "./types"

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

// Two people in one word, a selection over blocks, a long name, and two more.
const ALL: SampleCaret[] = [
    { person: ana, at: "Wat" },
    { person: ben, at: "Watch" },
    { person: sara, at: "Roll out to ten", selects: "support has" },
    { person: longName, at: "freeze" },
    { person: { name: "Lea Novak", hue: "teal" }, at: "Smoke" },
    { person: { name: "Omar Haddad", hue: "red" }, at: "--canary" },
]

const withCarets = (carets: readonly SampleCaret[]) => ({
    render: (args: DocumentEditorProps) => (
        <RemoteCarets carets={carets}>
            <EditorImpl {...args} />
        </RemoteCarets>
    ),
})

const meta = preview.meta({
    component: EditorImpl,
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

export const AgentEdit = meta.story({
    ...withCarets([
        {
            person: { name: "Assistant", hue: "blue" },
            at: "before the next step.",
            selects: "Watch the error rate",
            isChange: true,
        },
    ]),
    name: "Agent edit",
})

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
