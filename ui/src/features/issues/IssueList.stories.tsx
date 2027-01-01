import { fn } from "storybook/test"
import { KeyboardHost } from "@/test/keyboard-host"
import {
    sampleApps,
    sampleEpics,
    sampleIssues,
    sampleIssuesFor,
    sampleLabels,
    sampleMembers,
    sampleProjectPullRequests,
    sampleProjectSpend,
    sampleReleasedIssues,
    sampleReleaseViews,
    sampleStatuses,
} from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueList, IssueListError, IssueListLoading } from "./IssueList"
import type { IssueData } from "./issues-data"
import { pullRequestLink } from "./pull-requests-data"

const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))

const meta = preview.meta({
    title: "Blocks/Issues/Issue list",
    component: IssueList,
    args: {
        workspace: "acme",
        projectKey: "MOB",
        issues: sampleIssues,
        statuses: sampleStatuses,
        people,
        assignable: people,
        agents: people,
        labels: sampleLabels,
        epics: sampleEpics,
        releases: sampleReleaseViews,
        apps: sampleApps,
        onChange: fn(),
        onOpen: fn(),
        onPeek: fn(),
        onCreate: fn(),
    },
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[640px] w-full flex-col">
                <KeyboardHost />
                <Story />
            </div>
        ),
    ],
})

export const Grouped = meta.story({})

const labelled = sampleIssues.map((issue, index) => ({
    ...issue,
    label_ids: sampleLabels.slice(index % 3, (index % 3) + (index % 4)).map((label) => label.label_id),
}))

export const WithLabels = meta.story({
    args: { issues: labelled },
})

const epicIssues = sampleIssues.map((issue, index) => ({
    ...issue,
    epic_id: index % 4 === 3 ? (index === 3 ? "deleted-epic" : null) : (sampleEpics[index % 4]?.epic_id ?? null),
}))

/** GIVEN grouping "Epic" THEN bands follow the epics order, "No epic" is last, an unknown epic falls in "No epic" and no band shows a count. */
export const GroupedByEpic = meta.story({
    args: { issues: epicIssues, search: { groupBy: "epic" } },
})

const buildAgent = { id: "agent-1", name: "Build Agent", hue: "indigo" as const, agent: true }

export const Delegated = meta.story({
    args: {
        people: [...people, buildAgent],
        agents: [buildAgent],
        issues: sampleIssues.map((issue, index) => ({ ...issue, delegate_id: index % 2 ? null : buildAgent.id })),
    },
})

const pullRequests = new Map(sampleProjectPullRequests.map((item) => [item.issue_id, pullRequestLink(item)]))

export const WithPullRequests = meta.story({
    args: {
        pullRequests,
        people: [...people, buildAgent],
        agents: [buildAgent],
        issues: labelled.map((issue, index) => ({ ...issue, delegate_id: index % 3 ? null : buildAgent.id })),
    },
})

export const WithSpend = meta.story({
    args: { ...WithPullRequests.input.args, spend: new Map(sampleProjectSpend.map((item) => [item.issue_id, item])) },
})

export const Empty = meta.story({
    args: { issues: [] },
})

export const Loading = meta.story({
    args: { issues: [], isLoading: true },
})

export const ErrorState = meta.story({
    args: { issues: [], error: "Request failed (500)" },
})

export const Many = meta.story({
    args: { issues: sampleIssuesFor(500) },
})

export const LongTitles = meta.story({
    args: { issues: sampleIssuesFor(5).map((issue) => ({ ...issue, title: issue.title.repeat(4) })) },
})

export const Mobile = meta.story({
    args: {
        ...WithSpend.input.args,
        issues: sampleReleasedIssues.slice(0, 6).map((issue, index) => ({
            ...issue,
            app_ids: index === 0 ? [] : issue.app_ids,
            delegate_id: issue.type === "bug" ? buildAgent.id : issue.delegate_id,
            title: `${issue.title}. ${issue.title}.`,
            label_ids: sampleLabels.filter((label) => !label.archived_at).map((label) => label.label_id),
        })),
    },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const Narrow = meta.story({
    decorators: [
        (Story) => (
            <div className="w-[375px]">
                <Story />
            </div>
        ),
    ],
})

export const CollapsingAGroup = meta.story({})

export const NewIssueInAGroup = meta.story({})

export const KeyboardCursor = meta.story({})

export const KeyUpKeepsRowBelowStickyBand = meta.story({
    args: { issues: sampleIssuesFor(200) },
})

export const PickerOnTheFocusedRow = meta.story({})

export const StatusKeyOpensCentered = meta.story({})

export const SpacePeeksAfterAPickerCloses = meta.story({})

export const LoadingRows = meta.story({ render: () => <IssueListLoading /> })

export const LoadFailed = meta.story({
    render: () => <IssueListError message="Server exploded" onRetry={() => {}} />,
})

const baseIssue = sampleIssues[0] as IssueData

export const SortsByPriorityThenUpdated = meta.story({
    args: {
        issues: [
            {
                ...baseIssue,
                issue_id: "a",
                title: "No priority, newest",
                priority: 0,
                updated_at: "2026-03-01T00:00:00Z",
            },
            { ...baseIssue, issue_id: "b", title: "High, old", priority: 2, updated_at: "2026-01-01T00:00:00Z" },
            {
                ...baseIssue,
                issue_id: "c",
                title: "Urgent, oldest",
                priority: 1,
                updated_at: "2025-12-01T00:00:00Z",
            },
            { ...baseIssue, issue_id: "d", title: "High, new", priority: 2, updated_at: "2026-02-01T00:00:00Z" },
        ].map((issue) => ({ ...issue, status_id: sampleStatuses[0]?.status_id ?? "" })),
    },
})

export const EscapeReturnsFocusToTheTrigger = meta.story({})

export const GroupedByPriority = meta.story({
    args: { search: { groupBy: "priority" } },
})

export const GroupedByAssignee = meta.story({
    args: { search: { groupBy: "assignee" } },
})

export const NotGrouped = meta.story({
    args: { search: { groupBy: "none" } },
})

export const KeyboardInAnyGrouping = meta.story({
    args: { search: { groupBy: "priority" } },
})

/** GIVEN grouping by label and an issue with two labels WHEN J then K walk the list THEN each copy of it is its own stop. */
export const KeyboardWalksMultiLabelCopies = meta.story({
    args: {
        search: { groupBy: "label" },
        issues: [
            {
                ...sampleIssues[0],
                priority: 2,
                updated_at: "2026-02-02T00:00:00Z",
                label_ids: sampleLabels.slice(0, 2).map((label) => label.label_id),
            },
            {
                ...sampleIssues[1],
                priority: 2,
                updated_at: "2026-01-01T00:00:00Z",
                label_ids: sampleLabels.slice(0, 2).map((label) => label.label_id),
            },
        ] as IssueData[],
    },
})

export const HiddenUpdated = meta.story({
    args: { search: { hide: ["updated"] } },
})

export const HiddenLabels = meta.story({
    args: { issues: labelled, search: { hide: ["labels"] } },
})

export const CompletedHidden = meta.story({
    args: { search: { completed: false } },
})

/** A right-click on a row opens its menu within one 60 Hz frame. */
export const PerfRowMenuOpen = meta.story({
    tags: ["perf", "!dev"],
})

export const WithReleaseAndApps = meta.story({ args: { issues: sampleReleasedIssues } })

export const WithReleaseAndAppsDark = meta.story({ ...WithReleaseAndApps.input, globals: { theme: "dark" } })

export const GroupedByRelease = meta.story({
    args: { issues: sampleReleasedIssues, search: { groupBy: "release" } },
})

export const GroupedByApp = meta.story({
    args: { issues: sampleReleasedIssues, search: { groupBy: "app" } },
})

export const HiddenReleaseAndApp = meta.story({
    args: { issues: sampleReleasedIssues, search: { hide: ["release", "app"] } },
})
