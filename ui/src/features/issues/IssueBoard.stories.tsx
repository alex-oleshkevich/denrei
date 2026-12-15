import { EmptyState } from "@denrei/kit/components/app/chrome"
import { Toaster } from "@denrei/kit/components/ui/toast"
import { INTERACTION_BUDGET_MS, p95ToFrameReady } from "@denrei/kit/test/perf"
import { ListFilter } from "lucide-react"
import { expect, fn, mocked, screen, waitFor, within } from "storybook/test"
import {
    sampleEpics,
    sampleIssues,
    sampleIssuesFor,
    sampleLabels,
    sampleMembers,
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
const [backlog, todo, started, done] = sampleStatuses
const MANY_ISSUES = 1000
const RENDERED_CARDS_CEILING = 60
const SCROLL_STEP_PX = 97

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
        search: { layout: "board" },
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

const columnNames = (canvas: ReturnType<typeof within>) =>
    canvas.getAllByRole("region").map((column: HTMLElement) => column.getAttribute("aria-label"))

const cardsIn = (canvas: ReturnType<typeof within>, column: string) =>
    within(canvas.getByRole("region", { name: column })).queryAllByRole("group")

export const ByStatus = meta.story({
    play: async ({ canvas }) => {
        await expect(columnNames(canvas).slice(0, 4)).toEqual([backlog?.name, todo?.name, started?.name, done?.name])
        await expect(cardsIn(canvas, "Todo")).not.toHaveLength(0)
    },
})

export const ByPriority = meta.story({
    args: { search: { layout: "board", groupBy: "priority" } },
    play: async ({ canvas }) => {
        await expect(columnNames(canvas)).toEqual(["Urgent", "High", "Medium", "Low", "No priority"])
    },
})

export const ByAssignee = meta.story({
    args: { search: { layout: "board", groupBy: "assignee" } },
    play: async ({ canvas }) => {
        await expect(columnNames(canvas).at(-1)).toBe("Unassigned")
    },
})

const [offlineSync, paymentsV2, onboarding] = sampleEpics
const epicIssues = sampleIssuesFor(3).map((issue, index) => ({
    ...issue,
    assignee_id: people[1]?.id ?? null,
    epic_id: [offlineSync, paymentsV2, onboarding][index]?.epic_id ?? null,
}))

export const ByEpic = meta.story({
    args: { issues: epicIssues, search: { layout: "board", groupBy: "epic" } },
    play: async ({ canvas }) => {
        await expect(columnNames(canvas)).toEqual([...sampleEpics.map((epic) => epic.title), "No epic"])
    },
})

const dragFromOfflineSync = async (userEvent: { keyboard: (keys: string) => Promise<void> }, columns: number) => {
    const [card] = cardsIn(within(document.body), offlineSync?.title ?? "")
    card?.focus()
    await userEvent.keyboard("m")
    for (let column = 0; column < columns; column++) await userEvent.keyboard("{ArrowRight}")
    await userEvent.keyboard("m")
}

/** GIVEN the board by epic WHEN a card is dragged to "Payments v2" THEN only its epic_id is set, and the assignee does not change. */
export const DragToAnotherEpicSetsTheEpic = meta.story({
    args: { issues: epicIssues, search: { layout: "board", groupBy: "epic" } },
    play: async ({ args, userEvent }) => {
        await dragFromOfflineSync(userEvent, 1)

        await waitFor(() =>
            expect(args.onChange).toHaveBeenCalledWith(epicIssues[0]?.issue_id, { epic_id: paymentsV2?.epic_id }),
        )
    },
})

/** GIVEN the board by epic WHEN a card is dragged to "No epic" THEN its epic_id is null. */
export const DropOnNoEpicClearsTheEpic = meta.story({
    args: { issues: epicIssues, search: { layout: "board", groupBy: "epic" } },
    play: async ({ args, userEvent }) => {
        await dragFromOfflineSync(userEvent, 3)

        await waitFor(() => expect(args.onChange).toHaveBeenCalledWith(epicIssues[0]?.issue_id, { epic_id: null }))
    },
})

export const NoGrouping = meta.story({
    args: { search: { layout: "board", groupBy: "none" } },
    play: async ({ canvas, args, userEvent }) => {
        await expect(columnNames(canvas)).toEqual(["All issues"])
        cardsIn(canvas, "All issues")[0]?.focus()
        await userEvent.keyboard("m")
        await userEvent.keyboard("{ArrowRight}")
        await userEvent.keyboard("m")
        await expect(args.onChange).not.toHaveBeenCalled()
    },
})

export const AnnouncesMovesByKeyAndColumnName = meta.story({
    play: async ({ canvas, userEvent }) => {
        const card = cardsIn(canvas, "Todo")[0] as HTMLElement
        const key = `MOB-${sampleIssues.find((issue) => issue.title === card.getAttribute("aria-label"))?.number}`
        card.focus()
        await userEvent.keyboard("m")
        await userEvent.keyboard("{ArrowRight}")
        const live = document.querySelector("[aria-live]")
        await waitFor(() => expect(live).toHaveTextContent(`${key} is over ${started?.name}.`))
        await userEvent.keyboard("m")
        await waitFor(() => expect(live).toHaveTextContent(`${key} was dropped in ${started?.name}.`))
    },
})

export const WithLabels = meta.story({
    args: {
        issues: sampleIssues.map((issue, index) => ({
            ...issue,
            label_ids: sampleLabels.slice(index % 3, (index % 3) + 2).map((label) => label.label_id),
        })),
    },
})

export const EmptyColumnsAreStrips = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: `Show ${sampleStatuses[4]?.name}` }))
        await waitFor(() => expect(canvas.getByText("No issues")).toBeVisible())
    },
})

export const HideAndShowAColumn = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Hide Todo" }))
        await expect(canvas.queryByRole("button", { name: "Hide Todo" })).toBeNull()
        await userEvent.click(canvas.getByRole("button", { name: "Show Todo" }))
        await expect(canvas.getByRole("button", { name: "Hide Todo" })).toBeVisible()
    },
})

export const LongTitles = meta.story({
    args: { issues: sampleIssuesFor(8).map((issue) => ({ ...issue, title: issue.title.repeat(4) })) },
})

export const Loading = meta.story({ args: { issues: [], isLoading: true } })

export const LoadFailed = meta.story({ args: { issues: [], error: "Server exploded" } })

export const NoIssues = meta.story({
    args: { issues: [] },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "New issue" }))
        await expect(args.onCreate).toHaveBeenCalledTimes(1)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

const dragToDone = async (
    canvas: ReturnType<typeof within>,
    userEvent: { keyboard: (keys: string) => Promise<void> },
) => {
    const [card] = cardsIn(canvas, backlog?.name ?? "")
    card?.focus()
    await userEvent.keyboard("m")
    for (let column = 0; column < 3; column++) await userEvent.keyboard("{ArrowRight}")
    await userEvent.keyboard("m")
}

/** GIVEN board by status WHEN a card is dragged to Done THEN the status updates, the toast offers Undo, and Undo restores it. */
export const DragToDoneOffersUndo = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await dragToDone(canvas, userEvent)

        await waitFor(() =>
            expect(args.onChange).toHaveBeenCalledWith(expect.any(String), { status_id: done?.status_id }),
        )
        const issue_id = mocked(args.onChange).mock.calls[0]?.[0]
        await userEvent.click(await screen.findByRole("button", { name: "Undo" }))
        await expect(args.onChange).toHaveBeenLastCalledWith(issue_id, { status_id: backlog?.status_id })
    },
})

/** GIVEN a drop the server rejects WHEN a card is dragged to Done THEN no moved toast appears. */
export const FailedDropShowsNoMovedToast = meta.story({
    args: { onChange: fn(async () => false) },
    play: async ({ canvas, args, userEvent }) => {
        await dragToDone(canvas, userEvent)

        await waitFor(() => expect(args.onChange).toHaveBeenCalled())
        await expect(screen.queryByText(/moved to/)).not.toBeInTheDocument()
    },
})

/** GIVEN grouping by assignee WHEN only one member is assignable THEN agents and disabled members get no empty column. */
export const ByAssigneeOffersOnlyAssignable = meta.story({
    args: {
        search: { layout: "board", groupBy: "assignee" },
        issues: sampleIssues.map((issue) => ({ ...issue, assignee_id: null })),
        assignable: people.slice(0, 1),
    },
    play: async ({ canvas }) => {
        await expect(columnNames(canvas)).toEqual([people[0]?.name, "Unassigned"])
    },
})

/** GIVEN filters that match no issue THEN the board shows the filtered empty state. */
export const FilteredEmpty = meta.story({
    args: { issues: [], empty: <EmptyState icon={<ListFilter />} title="No issues match these filters." /> },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("No issues match these filters.")).toBeVisible()
    },
})

export const DragByPriorityChangesPriority = meta.story({
    args: { search: { layout: "board", groupBy: "priority" } },
    play: async ({ canvas, args, userEvent }) => {
        const [card] = cardsIn(canvas, "Urgent")
        card?.focus()
        await userEvent.keyboard("m")
        await userEvent.keyboard("{ArrowRight}")
        await userEvent.keyboard("m")
        await waitFor(() => expect(args.onChange).toHaveBeenCalledWith(expect.any(String), { priority: 2 }))
    },
})

export const DragByAssigneeToUnassigned = meta.story({
    args: { search: { layout: "board", groupBy: "assignee" } },
    play: async ({ canvas, args, userEvent }) => {
        const [card] = cardsIn(canvas, people[1]?.name ?? "")
        card?.focus()
        await userEvent.keyboard("m")
        for (let column = 0; column < people.length - 1; column++) await userEvent.keyboard("{ArrowRight}")
        await userEvent.keyboard("m")
        await waitFor(() => expect(args.onChange).toHaveBeenCalledWith(expect.any(String), { assignee_id: null }))
    },
})

const [bug, , frontend, backend] = sampleLabels
const labelIssues = sampleIssuesFor(2).map((issue, index) => ({
    ...issue,
    label_ids: index === 0 ? [bug?.label_id ?? "", frontend?.label_id ?? ""] : [],
}))

const dragFromFrontend = async (userEvent: { keyboard: (keys: string) => Promise<void> }, columns: number) => {
    const [card] = cardsIn(within(document.body), frontend?.name ?? "")
    card?.focus()
    await userEvent.keyboard("m")
    for (let column = 0; column < columns; column++) await userEvent.keyboard("{ArrowRight}")
    await userEvent.keyboard("m")
}

/** GIVEN group by label WHEN dragged from "Frontend" to "Backend" THEN "Frontend" is replaced by "Backend" and the other labels are kept. */
export const DragBetweenLabelsReplacesTheLabel = meta.story({
    args: { issues: labelIssues, search: { layout: "board", groupBy: "label" } },
    play: async ({ args, userEvent }) => {
        await dragFromFrontend(userEvent, 1)

        await waitFor(() =>
            expect(args.onChange).toHaveBeenCalledWith(labelIssues[0]?.issue_id, {
                label_ids: [bug?.label_id, backend?.label_id],
            }),
        )
        await userEvent.click(await screen.findByRole("button", { name: "Undo" }))
        await expect(args.onChange).toHaveBeenLastCalledWith(labelIssues[0]?.issue_id, {
            label_ids: labelIssues[0]?.label_ids,
        })
    },
})

/** GIVEN the "No label" column THEN dropping there removes the source label. */
export const DropOnNoLabelRemovesTheSourceLabel = meta.story({
    args: { issues: labelIssues, search: { layout: "board", groupBy: "label" } },
    play: async ({ args, userEvent }) => {
        await dragFromFrontend(userEvent, 4)

        await waitFor(() =>
            expect(args.onChange).toHaveBeenCalledWith(labelIssues[0]?.issue_id, { label_ids: [bug?.label_id] }),
        )
    },
})

const manyIssues = sampleIssuesFor(MANY_ISSUES).map((issue) => ({ ...issue, status_id: backlog?.status_id ?? "" }))

/** GIVEN a 1000-issue column THEN the DOM holds visible cards only. */
export const ThousandIssuesRenderVisibleCardsOnly = meta.story({
    args: { issues: manyIssues },
    play: async ({ canvas }) => {
        await waitFor(() => expect(cardsIn(canvas, backlog?.name ?? "").length).toBeGreaterThan(0))
        await expect(cardsIn(canvas, backlog?.name ?? "").length).toBeLessThan(RENDERED_CARDS_CEILING)
    },
})

/** GIVEN a 1000-issue column THEN scrolling stays within one 120 Hz frame. */
export const PerfScrollThousandIssues = meta.story({
    tags: ["perf", "!dev"],
    args: { issues: manyIssues },
    play: async ({ canvas }) => {
        const column = await canvas.findByRole("region", { name: backlog?.name })
        const body = column.querySelector<HTMLElement>(".overflow-y-auto")
        if (!body) throw new Error("column body not found")
        let top = 0
        const p95 = await p95ToFrameReady({
            run: () => {
                top += SCROLL_STEP_PX
                body.scrollTop = top
                body.dispatchEvent(new Event("scroll"))
            },
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

export const SpaceOpensPeek = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const [card] = cardsIn(canvas, backlog?.name ?? "")
        card?.focus()
        await userEvent.keyboard(" ")
        await expect(args.onPeek).toHaveBeenCalledOnce()
        await expect(args.onChange).not.toHaveBeenCalled()
    },
})

export const EnterOpensIssue = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const [card] = cardsIn(canvas, backlog?.name ?? "")
        card?.focus()
        await userEvent.keyboard("{Enter}")
        await expect(args.onOpen).toHaveBeenCalledOnce()
    },
})

export const MMovesCard = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const [card] = cardsIn(canvas, backlog?.name ?? "")
        card?.focus()
        await userEvent.keyboard("m")
        await userEvent.keyboard("{ArrowRight}")
        await userEvent.keyboard("{Enter}")
        await waitFor(() =>
            expect(args.onChange).toHaveBeenCalledWith(expect.any(String), { status_id: todo?.status_id }),
        )
        await expect(args.onOpen).not.toHaveBeenCalled()
    },
})
