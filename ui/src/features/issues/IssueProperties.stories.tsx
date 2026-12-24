import { PropStrip } from "@denrei/kit/components/app/properties"
import { Toaster } from "@denrei/kit/components/ui/toast"
import { HttpResponse, http } from "msw"
import type { ReactNode } from "react"
import { fn } from "storybook/test"
import {
    sampleApps,
    sampleEpics,
    sampleIssue,
    sampleIssues,
    sampleLabels,
    sampleMembers,
    sampleReleaseViews,
    sampleStatuses,
} from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueProperties, type IssuePropertiesProps } from "./IssueProperties"
import { useIssueProperties } from "./use-issue-properties"

const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))
const agents = [
    { id: "01900000-0000-7000-8000-0000000000b1", name: "Builder", hue: "indigo" as const },
    { id: "01900000-0000-7000-8000-0000000000b2", name: "Reviewer", hue: "indigo" as const },
]
const issue = sampleIssue

function ControlledProperties(props: IssuePropertiesProps) {
    const { open, openChange } = useIssueProperties()
    return <IssueProperties {...props} open={open} onOpenChange={openChange} />
}

const meta = preview.meta({
    title: "Blocks/Issues/Issue properties",
    component: IssueProperties,
    args: {
        workspace: "acme",
        issue,
        projectKey: "MOB",
        issues: sampleIssues,
        epics: sampleEpics,
        releases: sampleReleaseViews,
        apps: sampleApps,
        statuses: sampleStatuses,
        people,
        assignable: people,
        agents,
        labels: sampleLabels,
        onChange: fn(),
        open: null,
        onOpenChange: () => fn(),
    },
    render: (args) => <ControlledProperties {...args} />,
    decorators: [
        (Story) => (
            <Toaster>
                <div className="w-72 p-4">
                    <Story />
                </div>
            </Toaster>
        ),
    ],
})

export const Default = meta.story({})

export const Unassigned = meta.story({ args: { issue: { ...issue, assignee_id: null, type: "task" } } })

export const ChangesAssignee = meta.story({
    args: { issue: { ...issue, assignee_id: null } },
})

export const DelegatesToAgent = meta.story({})

export const ClearsDelegate = meta.story({
    args: { issue: { ...issue, delegate_id: agents[0]?.id ?? null }, people: [...people, ...agents] },
})

/** Opening the agent picker reaches the next frame within one 120 Hz frame. */
export const PerfOpenAgentPicker = meta.story({
    tags: ["perf", "!dev"],
})

export const DelegatedDark = meta.story({
    args: { issue: { ...issue, delegate_id: agents[0]?.id ?? null }, people: [...people, ...agents] },
    globals: { theme: "dark" },
})

const labelIds = (...names: string[]) =>
    names.map((name) => sampleLabels.find((label) => label.name === name)?.label_id ?? "")

export const WithLabels = meta.story({
    args: { issue: { ...issue, label_ids: labelIds("Bug", "Frontend") } },
})

/** Phones: one wrapping row of labeled chips under the title. */
const inStrip = (Story: () => ReactNode) => (
    <PropStrip>
        <Story />
    </PropStrip>
)

export const Strip = meta.story({
    args: { issue: { ...issue, label_ids: labelIds("Bug", "Frontend") } },
    decorators: [inStrip],
})

export const StripEmpty = meta.story({
    args: { issue: { ...issue, assignee_id: null, label_ids: [] } },
    decorators: [inStrip],
})

export const StripDark = meta.story({ ...Strip.input, globals: { theme: "dark" } })

export const ArchivedLabelShowsButIsNotOffered = meta.story({
    args: { issue: { ...issue, label_ids: labelIds("Legacy") } },
})

export const ManyLabelsWrap = meta.story({
    args: {
        issue: {
            ...issue,
            label_ids: labelIds("Bug", "Performance", "Frontend", "Backend", "iOS", "Legacy"),
        },
    },
})

const LABELS_URL = "/api/workspaces/create-label/labels"

export const CreatesLabelFromQuery = meta.story({
    args: { workspace: "create-label" },
    beforeEach({ msw }) {
        msw.use(
            http.post(LABELS_URL, async ({ request }) => {
                const input = (await request.json()) as { name: string; hue: string }
                return HttpResponse.json(
                    {
                        ...input,
                        label_id: "new-label",
                        project_id: null,
                        group_name: null,
                        description: "",
                        archived_at: null,
                    },
                    { status: 201 },
                )
            }),
        )
    },
})

export const CreateLabelFails = meta.story({
    args: { workspace: "create-label" },
    beforeEach({ msw }) {
        msw.use(
            http.post(LABELS_URL, () =>
                HttpResponse.json(
                    {
                        message: "The given data was invalid.",
                        errors: { name: ["A label with this name already exists."] },
                    },
                    { status: 422 },
                ),
            ),
        )
    },
})

export const NoLabels = meta.story({})

/** A keystroke in the label search reaches the next frame within one 120 Hz frame. */
export const PerfSearch = meta.story({
    tags: ["perf", "!dev"],
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const WithLabelsDark = meta.story({ ...WithLabels.input, globals: { theme: "dark" } })

export const WithParent = meta.story({
    args: { issue: { ...issue, parent_id: sampleIssues[1]?.issue_id ?? null } },
})

export const PicksParent = meta.story({})

export const SearchPutsTheMatchingIssueBeforeNoParent = meta.story({
    args: { issues: sampleIssues.map((item, index) => (index === 1 ? { ...item, title: "Parent issue" } : item)) },
})

export const ClearsParent = meta.story({
    args: { issue: { ...issue, parent_id: sampleIssues[1]?.issue_id ?? null } },
})

export const WithEpic = meta.story({
    args: { issue: { ...issue, epic_id: "e1" } },
})

export const PicksEpic = meta.story({})

export const ClearsEpic = meta.story({
    args: { issue: { ...issue, epic_id: "e1" } },
})

export const LongEpicTitleDark = meta.story({
    args: { issue: { ...issue, epic_id: "e3" } },
    globals: { theme: "dark" },
})

const appIds = (...names: string[]) => sampleApps.filter((app) => names.includes(app.name)).map((app) => app.app_id)

export const WithReleaseAndApps = meta.story({
    args: { issue: { ...issue, release_id: "r1", app_ids: appIds("Web", "iOS") } },
})

export const ReleasedRelease = meta.story({
    args: { issue: { ...issue, release_id: "r4", app_ids: appIds("Web") } },
})

export const CanceledRelease = meta.story({ args: { issue: { ...issue, release_id: "r5" } } })

export const LongReleaseAndAppsDark = meta.story({
    args: {
        issue: { ...issue, release_id: "long", app_ids: appIds("Web", "iOS", "Android", "Desktop", "Public API") },
        releases: sampleReleaseViews.map((release) => ({
            ...release,
            release_id: "long",
            name: "The December release with a very long name that has to truncate",
        })),
    },
    globals: { theme: "dark" },
})

export const NoReleasesOrApps = meta.story({ args: { releases: [], apps: [] } })
