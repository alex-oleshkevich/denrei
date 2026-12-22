import { EmptyState } from "@denrei/kit/components/app/chrome"
import { Toaster } from "@denrei/kit/components/ui/toast"
import { ListFilter } from "lucide-react"
import { fn } from "storybook/test"
import {
    sampleApps,
    sampleEpics,
    sampleIssues,
    sampleIssuesFor,
    sampleLabels,
    sampleMembers,
    sampleReleasedIssues,
    sampleReleaseViews,
    sampleStatuses,
} from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueBoard } from "./IssueBoard"

const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))
const [backlog] = sampleStatuses
const MANY_ISSUES = 1000

const meta = preview.meta({
    title: "Blocks/Issues/Issue board",
    component: IssueBoard,
    args: {
        workspace: "acme",
        projectKey: "MOB",
        issues: sampleIssues,
        statuses: sampleStatuses,
        people,
        assignable: people,
        agents: [],
        labels: sampleLabels,
        epics: sampleEpics,
        releases: sampleReleaseViews,
        apps: sampleApps,
        search: { layout: "board" },
        hasSubIssues: () => false,
        onChange: fn(async () => true),
        onOpen: fn(),
        onPeek: fn(),
        onCreate: fn(),
    },
    decorators: [
        (Story) => (
            <Toaster>
                <div className="@container/panel flex h-[640px] w-full flex-col">
                    <Story />
                </div>
            </Toaster>
        ),
    ],
})

export const ByStatus = meta.story({})

export const ByPriority = meta.story({
    args: { search: { layout: "board", groupBy: "priority" } },
})

export const ByAssignee = meta.story({
    args: { search: { layout: "board", groupBy: "assignee" } },
})

const [offlineSync, paymentsV2, onboarding] = sampleEpics
const epicIssues = sampleIssuesFor(3).map((issue, index) => ({
    ...issue,
    assignee_id: people[1]?.id ?? null,
    epic_id: [offlineSync, paymentsV2, onboarding][index]?.epic_id ?? null,
}))

export const ByEpic = meta.story({
    args: { issues: epicIssues, search: { layout: "board", groupBy: "epic" } },
})

/** GIVEN the board by epic WHEN a card is dragged to "Payments v2" THEN only its epic_id is set, and the assignee does not change. */
export const DragToAnotherEpicSetsTheEpic = meta.story({
    args: { issues: epicIssues, search: { layout: "board", groupBy: "epic" } },
})

/** GIVEN the board by epic WHEN a card is dragged to "No epic" THEN its epic_id is null. */
export const DropOnNoEpicClearsTheEpic = meta.story({
    args: { issues: epicIssues, search: { layout: "board", groupBy: "epic" } },
})

export const NoGrouping = meta.story({
    args: { search: { layout: "board", groupBy: "none" } },
})

export const AnnouncesMovesByKeyAndColumnName = meta.story({})

export const WithLabels = meta.story({
    args: {
        issues: sampleIssues.map((issue, index) => ({
            ...issue,
            label_ids: sampleLabels.slice(index % 3, (index % 3) + 2).map((label) => label.label_id),
        })),
    },
})

export const EmptyColumnsAreStrips = meta.story({})

export const HideAndShowAColumn = meta.story({})

export const LongTitles = meta.story({
    args: { issues: sampleIssuesFor(8).map((issue) => ({ ...issue, title: issue.title.repeat(4) })) },
})

export const Loading = meta.story({ args: { issues: [], isLoading: true } })

export const LoadFailed = meta.story({ args: { issues: [], error: "Server exploded" } })

export const NoIssues = meta.story({
    args: { issues: [] },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

/** GIVEN board by status WHEN a card is dragged to Done THEN the status updates, the toast offers Undo, and Undo restores it. */
export const DragToDoneOffersUndo = meta.story({})

/** GIVEN a drop the server rejects WHEN a card is dragged to Done THEN no moved toast appears. */
export const FailedDropShowsNoMovedToast = meta.story({
    args: { onChange: fn(async () => false) },
})

/** GIVEN grouping by assignee WHEN only one member is assignable THEN agents and disabled members get no empty column. */
export const ByAssigneeOffersOnlyAssignable = meta.story({
    args: {
        search: { layout: "board", groupBy: "assignee" },
        issues: sampleIssues.map((issue) => ({ ...issue, assignee_id: null })),
        assignable: people.slice(0, 1),
    },
})

/** GIVEN filters that match no issue THEN the board shows the filtered empty state. */
export const FilteredEmpty = meta.story({
    args: { issues: [], empty: <EmptyState icon={<ListFilter />} title="No issues match these filters." /> },
})

export const DragByPriorityChangesPriority = meta.story({
    args: { search: { layout: "board", groupBy: "priority" } },
})

export const DragByAssigneeToUnassigned = meta.story({
    args: { search: { layout: "board", groupBy: "assignee" } },
})

const [bug, , frontend] = sampleLabels
const labelIssues = sampleIssuesFor(2).map((issue, index) => ({
    ...issue,
    label_ids: index === 0 ? [bug?.label_id ?? "", frontend?.label_id ?? ""] : [],
}))

/** GIVEN group by label WHEN dragged from "Frontend" to "Backend" THEN "Frontend" is replaced by "Backend" and the other labels are kept. */
export const DragBetweenLabelsReplacesTheLabel = meta.story({
    args: { issues: labelIssues, search: { layout: "board", groupBy: "label" } },
})

/** GIVEN the "No label" column THEN dropping there removes the source label. */
export const DropOnNoLabelRemovesTheSourceLabel = meta.story({
    args: { issues: labelIssues, search: { layout: "board", groupBy: "label" } },
})

const manyIssues = sampleIssuesFor(MANY_ISSUES).map((issue) => ({ ...issue, status_id: backlog?.status_id ?? "" }))

/** GIVEN a 1000-issue column THEN the DOM holds visible cards only. */
export const ThousandIssuesRenderVisibleCardsOnly = meta.story({
    args: { issues: manyIssues },
})

/** GIVEN a 1000-issue column THEN scrolling stays within one 120 Hz frame. */
export const PerfScrollThousandIssues = meta.story({
    tags: ["perf", "!dev"],
    args: { issues: manyIssues },
})

export const SpaceOpensPeek = meta.story({})

export const EnterOpensIssue = meta.story({})

export const MMovesCard = meta.story({})

export const ByRelease = meta.story({
    args: { issues: sampleReleasedIssues, search: { layout: "board", groupBy: "release" } },
})

export const ByApp = meta.story({
    args: { issues: sampleReleasedIssues, search: { layout: "board", groupBy: "app" } },
})

export const ByAppDark = meta.story({ ...ByApp.input, globals: { theme: "dark" } })
