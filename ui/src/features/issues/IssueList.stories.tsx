import { closeWithEscape, OVERLAY_BUDGET_MS, p95ToFrameReady } from "@denrei/kit/test/perf"
import { expect, fn, waitFor, within } from "storybook/test"
import { compactAgo } from "@/lib/dates"
import { KeyboardHost } from "@/test/keyboard-host"
import {
    sampleEpics,
    sampleIssues,
    sampleIssuesFor,
    sampleLabels,
    sampleMembers,
    sampleStatuses,
} from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueList, IssueListError, IssueListLoading } from "./IssueList"
import type { IssueData } from "./issues-data"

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

export const Grouped = meta.story({
    play: async ({ canvas }) => {
        const list = await canvas.findByRole("group", { name: "Issues" })
        const bands = within(list).getAllByRole("button", { expanded: true })
        await expect(bands.map((band) => band.textContent)).toEqual(["Backlog", "Todo", "In Progress", "Done"])
        await expect(canvas.getAllByText("MOB-12")[0]).toBeVisible()
    },
})

const labelled = sampleIssues.map((issue, index) => ({
    ...issue,
    label_ids: sampleLabels.slice(index % 3, (index % 3) + (index % 4)).map((label) => label.label_id),
}))

export const WithLabels = meta.story({
    args: { issues: labelled },
    play: async ({ canvas }) => {
        await expect((await canvas.findAllByText("Frontend")).length).toBeGreaterThan(0)
    },
})

const epicIssues = sampleIssues.map((issue, index) => ({
    ...issue,
    epic_id: index % 4 === 3 ? (index === 3 ? "deleted-epic" : null) : (sampleEpics[index % 4]?.epic_id ?? null),
}))

/** GIVEN grouping "Epic" THEN bands follow the epics order, "No epic" is last, an unknown epic falls in "No epic" and no band shows a count. */
export const GroupedByEpic = meta.story({
    args: { issues: epicIssues, search: { groupBy: "epic" } },
    play: async ({ canvas }) => {
        const list = await canvas.findByRole("group", { name: "Issues" })
        const bands = within(list).getAllByRole("button", { expanded: true })
        await expect(bands.map((band) => band.textContent)).toEqual([
            sampleEpics[0]?.title,
            sampleEpics[1]?.title,
            sampleEpics[2]?.title,
            "No epic",
        ])
    },
})

export const Empty = meta.story({
    args: { issues: [] },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByText("No issues yet")).toBeVisible())
        await canvas.getByRole("button", { name: "New issue" }).click()
    },
})

export const Loading = meta.story({
    args: { issues: [], isLoading: true },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("status", { name: "Loading issues" })).toBeVisible())
    },
})

export const ErrorState = meta.story({
    args: { issues: [], error: "Request failed (500)" },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("alert")).toHaveTextContent("Could not load issues")
    },
})

export const Many = meta.story({
    args: { issues: sampleIssuesFor(500) },
    play: async ({ canvas }) => {
        await canvas.findByRole("group", { name: "Issues" })
        await waitFor(() => expect(canvas.getAllByText(/^MOB-\d+$/).length).toBeLessThan(120))
    },
})

export const LongTitles = meta.story({
    args: { issues: sampleIssuesFor(5).map((issue) => ({ ...issue, title: issue.title.repeat(4) })) },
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

export const CollapsingAGroup = meta.story({
    play: async ({ canvas, userEvent }) => {
        await canvas.findByRole("group", { name: "Issues" })
        await expect(canvas.getAllByText("MOB-12")[0]).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: /^Backlog/, expanded: true }))
        await expect(canvas.getByRole("button", { name: /^Backlog/ })).toHaveAttribute("aria-expanded", "false")
        await expect(canvas.queryAllByText("MOB-12")).toHaveLength(0)
    },
})

export const NewIssueInAGroup = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await canvas.findByRole("group", { name: "Issues" })
        await userEvent.click(canvas.getByRole("button", { name: "New issue in Todo" }))
        await expect(args.onCreate).toHaveBeenCalledWith(sampleStatuses[1]?.status_id)
    },
})

export const KeyboardCursor = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await canvas.findByRole("group", { name: "Issues" })
        await userEvent.keyboard("j")
        await userEvent.keyboard(" ")
        await expect(args.onPeek).toHaveBeenCalledTimes(1)
        await userEvent.keyboard("j")
        await userEvent.keyboard("k")
        await userEvent.keyboard("{Enter}")
        await expect(args.onOpen).toHaveBeenCalledTimes(1)
        const [opened] = (args.onOpen as ReturnType<typeof fn>).mock.calls[0] ?? []
        await expect(opened?.number).toBeDefined()
    },
})

export const KeyUpKeepsRowBelowStickyBand = meta.story({
    args: { issues: sampleIssuesFor(200) },
    play: async ({ canvas, userEvent }) => {
        // GIVEN a long list with the cursor scrolled far down
        await canvas.findByRole("group", { name: "Issues" })
        for (let step = 0; step < 40; step++) await userEvent.keyboard("j")
        // WHEN K moves the cursor up past the top of the viewport
        for (let step = 0; step < 25; step++) await userEvent.keyboard("k")
        // THEN the focused row stays fully below the sticky group band
        await waitFor(() => {
            const row = document.querySelector("[data-focused]")
            const band = document.querySelector(".sticky")
            expect(row).not.toBeNull()
            expect(band).not.toBeNull()
            expect(row?.getBoundingClientRect().top).toBeGreaterThanOrEqual(band?.getBoundingClientRect().bottom ?? 0)
        })
    },
})

export const PickerOnTheFocusedRow = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await canvas.findByRole("group", { name: "Issues" })
        await userEvent.keyboard("j")
        await userEvent.keyboard("p")
        await userEvent.click(await within(document.body).findByRole("option", { name: /Urgent/ }))
        await expect(args.onChange).toHaveBeenCalledWith(expect.any(String), { priority: 1 })
    },
})

export const StatusKeyOpensCentered = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        // GIVEN an issue list with the cursor on its first row
        await canvas.findByRole("group", { name: "Issues" })
        await userEvent.keyboard("j")
        const firstRow = canvas.getAllByRole("link")[0]?.closest("[data-issue-id]")
        // WHEN S is pressed and "Done" is chosen
        await userEvent.keyboard("s")
        const done = await within(document.body).findByRole("option", { name: /Done/ })
        // THEN the options show in the centered dialog, the first row gets Done, and focus is back on the list
        await expect(done.closest('[data-slot="dialog-content"]')).not.toBeNull()
        await userEvent.click(done)
        const doneId = sampleStatuses.find((status) => status.name === "Done")?.status_id
        await expect(args.onChange).toHaveBeenCalledWith(firstRow?.getAttribute("data-issue-id"), {
            status_id: doneId,
        })
        await waitFor(() => expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull())
        await expect(canvas.getByRole("group", { name: "Issues" }).contains(document.activeElement)).toBe(true)
    },
})

export const SpacePeeksAfterAPickerCloses = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await canvas.findByRole("group", { name: "Issues" })
        await userEvent.keyboard("j")
        await userEvent.keyboard("a")
        await within(document.body).findByRole("option", { name: /Unassigned|No assignee/i })
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(within(document.body).queryByRole("option")).toBeNull())
        await userEvent.keyboard(" ")
        await expect(args.onPeek).toHaveBeenCalledTimes(1)
        await expect(within(document.body).queryByRole("option")).toBeNull()
    },
})

export const LoadingRows = meta.story({ render: () => <IssueListLoading /> })

export const LoadFailed = meta.story({
    render: () => <IssueListError message="Server exploded" />,
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("alert")).toHaveTextContent("Could not load issues")
    },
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
    play: async ({ canvas }) => {
        const titles = (await canvas.findAllByRole("link")).map((link) => link.textContent)
        await expect(titles.filter((title) => title?.includes(","))).toEqual([
            expect.stringContaining("Urgent, oldest"),
            expect.stringContaining("High, new"),
            expect.stringContaining("High, old"),
            expect.stringContaining("No priority, newest"),
        ])
    },
})

export const EscapeReturnsFocusToTheTrigger = meta.story({
    play: async ({ canvas, userEvent }) => {
        await canvas.findByRole("group", { name: "Issues" })
        const trigger = canvas.getAllByRole("button", { name: /^Status:/ })[0] as HTMLElement
        while (document.activeElement !== trigger) await userEvent.tab()
        await userEvent.keyboard("{Enter}")
        await within(document.body).findByRole("option", { name: /Todo/ })
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(trigger).toHaveFocus())
    },
})

const bandNames = (list: HTMLElement) =>
    within(list)
        .getAllByRole("button", { expanded: true })
        .map((band) => band.textContent)

export const GroupedByPriority = meta.story({
    args: { search: { groupBy: "priority" } },
    play: async ({ canvas }) => {
        const list = await canvas.findByRole("group", { name: "Issues" })
        await expect(bandNames(list)).toEqual(["Urgent", "High", "Medium", "Low", "No priority"])
    },
})

export const GroupedByAssignee = meta.story({
    args: { search: { groupBy: "assignee" } },
    play: async ({ canvas }) => {
        const list = await canvas.findByRole("group", { name: "Issues" })
        await expect(bandNames(list).at(-1)).toBe("Unassigned")
        await expect(canvas.queryByRole("button", { name: /^New issue in/ })).toBeNull()
    },
})

export const NotGrouped = meta.story({
    args: { search: { groupBy: "none" } },
    play: async ({ canvas }) => {
        const list = await canvas.findByRole("group", { name: "Issues" })
        await expect(within(list).queryAllByRole("button", { expanded: true })).toHaveLength(0)
    },
})

export const KeyboardInAnyGrouping = meta.story({
    args: { search: { groupBy: "priority" } },
    play: async ({ args, canvas, userEvent }) => {
        await canvas.findByRole("group", { name: "Issues" })
        await userEvent.keyboard("j")
        await userEvent.keyboard("j")
        await userEvent.keyboard("k")
        await userEvent.keyboard(" ")
        await expect(args.onPeek).toHaveBeenCalledWith(expect.objectContaining({ priority: 1 }))
        await userEvent.keyboard("{Enter}")
        await expect(args.onOpen).toHaveBeenCalledWith(expect.objectContaining({ priority: 1 }))
    },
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
    play: async ({ args, canvas, userEvent }) => {
        await canvas.findByRole("group", { name: "Issues" })
        for (const key of ["j", "j", "j", "k", " "]) await userEvent.keyboard(key)
        await expect(args.onPeek).toHaveBeenCalledWith(expect.objectContaining({ issue_id: sampleIssues[1]?.issue_id }))
    },
})

export const HiddenUpdated = meta.story({
    args: { search: { hide: ["updated"] } },
    play: async ({ canvas }) => {
        await canvas.findByRole("group", { name: "Issues" })
        await expect(canvas.queryAllByText(compactAgo(sampleIssues[0]?.updated_at ?? ""))).toHaveLength(0)
    },
})

export const HiddenLabels = meta.story({
    args: { issues: labelled, search: { hide: ["labels"] } },
    play: async ({ canvas }) => {
        await canvas.findByRole("group", { name: "Issues" })
        await expect(canvas.queryAllByText("Frontend")).toHaveLength(0)
    },
})

export const CompletedHidden = meta.story({
    args: { search: { completed: false } },
    play: async ({ canvas }) => {
        const list = await canvas.findByRole("group", { name: "Issues" })
        await expect(bandNames(list)).toEqual(["Backlog", "Todo", "In Progress"])
    },
})

/** A right-click on a row opens its menu within one 60 Hz frame. */
export const PerfRowMenuOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const row = (await canvas.findAllByRole("link"))[0]?.closest("[data-issue-id]") as HTMLElement
        const { left, top } = row.getBoundingClientRect()
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape('[data-slot="context-menu-content"]'),
            run: () =>
                row.dispatchEvent(
                    new MouseEvent("contextmenu", {
                        bubbles: true,
                        cancelable: true,
                        clientX: left + 8,
                        clientY: top + 8,
                    }),
                ),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})
