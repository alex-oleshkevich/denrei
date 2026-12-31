import { ReferenceChip } from "@denrei/editor"
import { QueryClientProvider } from "@tanstack/react-query"
import { HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { useLinkSearchSource } from "@/features/issues"
import { queryClient } from "@/lib/query-client"
import preview from "../../../.storybook/preview"
import { EpicMain, type EpicMainProps } from "./EpicMain"
import { noCounts, sampleEpic } from "./epics-sample"

const epic = sampleEpic({
    epic_id: "e1",
    title: "Offline sync",
    description: "Cache the last 7 days of issues so the app works on a plane.",
    hue: "teal",
})

const meta = preview.meta({
    title: "Blocks/Epics/Epic main",
    component: EpicMain,
    args: { epic, onChange: fn() },
    parameters: { layout: "fullscreen" },
    decorators: [
        (Story) => (
            <div className="@container/main w-full">
                <Story />
            </div>
        ),
    ],
})

export const Loaded = meta.story({})

export const NoIssues = meta.story({
    args: {
        epic: { ...epic, state: "planned", counted_issues: 0, completed_issues: 0, category_counts: noCounts },
        children: <p className="mt-6 text-fg-tertiary text-ui">No issues in this epic</p>,
    },
})

export const AllDone = meta.story({
    args: {
        epic: {
            ...epic,
            state: "done",
            counted_issues: 6,
            completed_issues: 6,
            category_counts: { ...noCounts, completed: 6 },
        },
    },
})

export const LongTitleAndDescription = meta.story({
    args: {
        epic: {
            ...epic,
            title: "Offline-first sync of the last seven days of issues, comments and attachments for the mobile app on a plane",
            description: "Cache the last 7 days of issues so the app works on a plane. ".repeat(12),
        },
    },
})

export const SavesTitleOnEnter = meta.story({})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const LONG_LINE = "x".repeat(160)
const LONG_URL = `https://example.com/${"segment/".repeat(25)}`
const LONG_BODY = `\`\`\`\n${LONG_LINE}\n\`\`\`\n\n${LONG_URL}`

export const LongUnbrokenBodyMobile = meta.story({
    args: { epic: { ...epic, description: LONG_BODY } },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const EmptyBodyKeepsColumnWidth = meta.story({
    args: { epic: { ...epic, description: "" } },
})

export const EmptyTitleKeepsSaved = meta.story({})

export const EpicChip = meta.story({
    args: {
        epic: { ...epic, description: "Follows [[epic:e2]] closely." },
        renderReference: ({ kind }) => <ReferenceChip label={kind === "epic" ? "Store review" : "Other"} />,
    },
})

const SUGGESTIONS = [
    { id: "p1", kind: "page", title: "Launch plan", home: "MOB", state: "live" },
    { id: "e2", kind: "epic", title: "Launch", home: "MOB", state: "live" },
]

function LinkSourceMain(args: EpicMainProps) {
    const source = useLinkSearchSource("acme")
    return (
        <QueryClientProvider client={queryClient}>
            <EpicMain {...args} references={[source]} />
        </QueryClientProvider>
    )
}

export const PicksEpicFromLinkSource = meta.story({
    render: (args) => <LinkSourceMain {...args} />,
    args: { epic: { ...epic, description: "" } },
    beforeEach: ({ msw }) => {
        msw.use(http.get("/api/workspaces/acme/link-targets/search", () => HttpResponse.json(SUGGESTIONS)))
    },
})

export const UndoRemovesEpicChip = meta.story({
    ...PicksEpicFromLinkSource.input,
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const LongUnbrokenTitleMobile = meta.story({
    args: { epic: { ...epic, title: "L".repeat(255) } },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
