import { Button } from "@denrei/kit/components/ui/button"
import {
    closeWithEscape,
    INTERACTION_BUDGET_MS,
    OVERLAY_BUDGET_MS,
    p95ToFrameReady,
    press,
    typeInto,
} from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import { sampleEpics, sampleIssuesFor } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { AddIssuesPicker, type AddIssuesPickerProps } from "./AddIssuesPicker"

const EPIC_ID = "e1"
const OTHER_EPIC_ID = "e2"
const MANY_ISSUES = 1000

const withEpics = (count: number) =>
    sampleIssuesFor(count).map((issue, index) => ({
        ...issue,
        epic_id: index === 1 ? OTHER_EPIC_ID : index === 5 ? EPIC_ID : null,
    }))

function Stateful(args: AddIssuesPickerProps) {
    const [issues, setIssues] = useState(args.issues)
    return (
        <AddIssuesPicker
            {...args}
            issues={issues}
            onChange={(issue_id, epic_id) => {
                args.onChange(issue_id, epic_id)
                setIssues((current) =>
                    current.map((issue) => (issue.issue_id === issue_id ? { ...issue, epic_id } : issue)),
                )
            }}
        >
            <Button variant="outline">Add issues</Button>
        </AddIssuesPicker>
    )
}

const openStory = { parameters: { docs: { story: { inline: false, iframeHeight: "420px" } } } }

const meta = preview.meta({
    title: "Blocks/Epics/Add issues picker",
    tags: ["autodocs"],
    component: AddIssuesPicker,
    args: {
        projectKey: "MOB",
        epic_id: EPIC_ID,
        issues: withEpics(12),
        epics: sampleEpics,
        onChange: fn(),
        children: <button type="button">Add issues</button>,
    },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const Default = meta.story({
    ...openStory,
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add issues" }))
        await waitFor(() => expect(screen.getByRole("option", { name: /MOB-11 / })).toBeVisible())
        await expect(screen.queryByRole("option", { name: /MOB-7 / })).toBeNull()
        await userEvent.click(screen.getByRole("option", { name: /MOB-9 / }))
        await expect(args.onChange).toHaveBeenCalledWith(args.issues[3]?.issue_id, EPIC_ID)
        await waitFor(() =>
            expect(within(screen.getByRole("option", { name: /MOB-9 / })).getByLabelText("Selected")).toBeVisible(),
        )
    },
})

export const OpenDark = meta.story({
    ...openStory,
    globals: { theme: "dark" },
    play: Default.input.play,
})

export const InAnotherEpic = meta.story({
    ...openStory,
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add issues" }))
        const moved = await screen.findByRole("option", { name: /MOB-11 / })
        await waitFor(() => expect(within(moved).getByText("Payments v2")).toBeVisible())
        await userEvent.click(moved)
        await expect(args.onChange).toHaveBeenCalledWith(args.issues[1]?.issue_id, EPIC_ID)
    },
})

export const PickAgainRestores = meta.story({
    ...openStory,
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add issues" }))
        const moved = await screen.findByRole("option", { name: /MOB-11 / })
        await userEvent.click(moved)
        await userEvent.click(moved)
        await expect(args.onChange).toHaveBeenLastCalledWith(args.issues[1]?.issue_id, OTHER_EPIC_ID)
        const fresh = screen.getByRole("option", { name: /MOB-9 / })
        await userEvent.click(fresh)
        await userEvent.click(fresh)
        await expect(args.onChange).toHaveBeenLastCalledWith(args.issues[3]?.issue_id, null)
        await expect(screen.getAllByRole("option")).toHaveLength(11)
    },
})

export const Search = meta.story({
    ...openStory,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add issues" }))
        await userEvent.keyboard("mob-10")
        await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1))
    },
})

export const NoMatch = meta.story({
    ...openStory,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add issues" }))
        await userEvent.keyboard("zzz")
        await waitFor(() => expect(screen.getByText("No issues found")).toBeVisible())
    },
})

export const NoCandidates = meta.story({
    ...openStory,
    args: { issues: withEpics(12).map((issue) => ({ ...issue, epic_id: EPIC_ID })) },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add issues" }))
        await waitFor(() => expect(screen.getByText("No other issues in this project")).toBeVisible())
    },
})

export const LongTitles = meta.story({
    ...openStory,
    args: {
        issues: withEpics(12).map((issue) => ({
            ...issue,
            title: "A very long issue title that has to truncate inside the picker row without pushing the trail out",
        })),
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add issues" }))
        await waitFor(() => expect(screen.getByRole("option", { name: /MOB-11 / })).toBeVisible())
    },
})

export const ManyIssues = meta.story({
    ...openStory,
    args: { issues: withEpics(MANY_ISSUES) },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add issues" }))
        await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(20))
    },
})

export const Perf = meta.story({
    tags: ["perf", "!dev"],
    args: { issues: withEpics(MANY_ISSUES) },
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Add issues" })
        const openP95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=popover-content]"),
            run: () => press(trigger),
        })
        await expect(openP95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
        press(trigger)
        const input = await screen.findByPlaceholderText("Add issues…")
        const typeP95 = await p95ToFrameReady({ run: () => typeInto(input as HTMLInputElement, "a") })
        await expect(typeP95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
