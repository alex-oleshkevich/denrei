import { OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, userEvent, waitFor, within } from "storybook/test"
import { sampleIssue, sampleIssues, sampleMembers, sampleStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueSubIssues } from "./IssueSubIssues"

const STORAGE_KEY = "denrei.issue.sub-issues"

const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))
const subIssues = sampleIssues.slice(1, 4).map((issue) => ({ ...issue, parent_id: sampleIssue.issue_id }))

const meta = preview.meta({
    title: "Blocks/Issues/Sub-issues",
    component: IssueSubIssues,
    args: {
        workspace: "acme",
        projectKey: "MOB",
        subIssues,
        statuses: sampleStatuses,
        people,
        assignable: people,
        onChange: fn(),
        onCreate: fn(),
        onAttach: fn(),
    },
    beforeEach: () => localStorage.removeItem(STORAGE_KEY),
    decorators: [
        (Story) => (
            <div className="@container/panel mx-auto flex w-full max-w-3xl flex-col">
                <Story />
            </div>
        ),
    ],
})

export const WithChildren = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /^Sub-issues/ })).toHaveAttribute("aria-expanded", "true")
        await expect(canvas.getByRole("img", { name: "1 of 3" })).toBeVisible()
        await expect(canvas.queryByText("1/3")).toBeNull()
        const links = within(canvas.getByRole("group", { name: "Sub-issues" })).getAllByRole("link")
        await expect(links.map((link) => link.getAttribute("href"))).toEqual([
            "/acme/issue/MOB-11",
            "/acme/issue/MOB-10",
            "/acme/issue/MOB-9",
        ])
    },
})

export const Empty = meta.story({
    args: { subIssues: [] },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("button", { name: /^Sub-issues/ })).toBeNull()
        await expect(canvas.getByRole("button", { name: "Add sub-issues" })).toBeVisible()
    },
})

export const InlineAdd = meta.story({
    args: { subIssues: [] },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add sub-issues" }))
        const input = canvas.getByRole("textbox", { name: "Sub-issue title" })
        await expect(input).toHaveFocus()

        await userEvent.type(input, "Fix A{Enter}")
        await userEvent.type(input, "Fix B{Enter}")
        await expect(args.onCreate).toHaveBeenNthCalledWith(1, "Fix A")
        await expect(args.onCreate).toHaveBeenNthCalledWith(2, "Fix B")
        await expect(input).toHaveValue("")

        await userEvent.keyboard("{Escape}")
        await expect(canvas.queryByRole("textbox", { name: "Sub-issue title" })).toBeNull()
        await expect(canvas.getByRole("button", { name: "Add sub-issues" })).toHaveFocus()
    },
})

export const AddWithChildren = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add sub-issues" }))
        await userEvent.type(canvas.getByRole("textbox", { name: "Sub-issue title" }), "  Fix C  {Enter}{Escape}")
        await expect(args.onCreate).toHaveBeenCalledTimes(1)
        await expect(args.onCreate).toHaveBeenCalledWith("Fix C")
        await expect(canvas.queryByRole("textbox", { name: "Sub-issue title" })).toBeNull()
        await expect(canvas.getByRole("button", { name: "Add sub-issues" })).toHaveFocus()
    },
})

export const AddWhileCollapsed = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /^Sub-issues/ }))
        await expect(canvas.queryByRole("group", { name: "Sub-issues" })).toBeNull()
        await userEvent.click(canvas.getByRole("button", { name: "Add sub-issues" }))
        await expect(canvas.getByRole("textbox", { name: "Sub-issue title" })).toHaveFocus()
    },
})

export const StatusChangeUpdatesProgress = meta.story({
    render: (args) => {
        const [current, setCurrent] = useState(args.subIssues)
        return (
            <IssueSubIssues
                {...args}
                subIssues={current}
                onChange={(issue_id, change) => {
                    args.onChange(issue_id, change)
                    setCurrent((issues) =>
                        issues.map((issue) => (issue.issue_id === issue_id ? { ...issue, ...change } : issue)),
                    )
                }}
            />
        )
    },
    play: async ({ canvas, userEvent }) => {
        await expect(canvas.getByRole("img", { name: "1 of 3" })).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Status: Todo" }))
        await userEvent.click(await screen.findByRole("option", { name: /Done/ }))
        await waitFor(() => expect(canvas.getByRole("img", { name: "2 of 3" })).toBeVisible())
    },
})

export const LongTitles = meta.story({
    args: {
        subIssues: subIssues.map((issue) => ({
            ...issue,
            title: `${issue.title}, which also breaks when the shipping address has a very long second line that wraps`,
        })),
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({
    decorators: [
        (Story) => (
            <div className="@container/panel w-[375px]">
                <Story />
            </div>
        ),
    ],
})

// GIVEN the paperclip next to Add sub-issues
// WHEN it is clicked
// THEN onAttach opens the file chooser
export const PaperclipWhenEmpty = meta.story({
    args: { subIssues: [] },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add reference" }))
        await expect(args.onAttach).toHaveBeenCalledOnce()
    },
})

export const PaperclipInTheHeader = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add reference" }))
        await expect(args.onAttach).toHaveBeenCalledOnce()
    },
})

export const RemoveFromParent = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getAllByRole("button", { name: "Sub-issue actions" })[0] as HTMLElement)
        await userEvent.click(await screen.findByRole("menuitem", { name: "Remove from parent" }))
        await expect(args.onChange).toHaveBeenCalledWith(subIssues[0]?.issue_id, { parent_id: null })
    },
})

export const PerfMenuOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = canvas.getAllByRole("button", { name: "Sub-issue actions" })[0] as HTMLElement
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                await userEvent.keyboard("{Escape}")
                await waitFor(() => expect(within(document.body).queryByRole("menu")).toBeNull())
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})
