import { Button } from "@denrei/kit/components/ui/button"
import { expect, fn, screen, waitFor } from "storybook/test"
import { sampleIssuesFor } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssuePicker } from "./IssuePicker"

const issues = sampleIssuesFor(12)
const self = issues[0]?.issue_id ?? ""

const meta = preview.meta({
    title: "Blocks/Issues/Issue picker",
    component: IssuePicker,
    args: {
        projectKey: "PAY",
        issues,
        excludedIds: [self],
        placeholder: "Set parent issue…",
        onSelect: fn(),
        children: <Button variant="ghost">Set parent</Button>,
    },
    parameters: { layout: "padded" },
})

export const Closed = meta.story()

export const Open = meta.story({
    args: { open: true },
    play: async () => {
        await waitFor(() => expect(screen.getByRole("option", { name: /^PAY-11 Add CSV export/ })).toBeVisible())
        await expect(screen.queryByRole("option", { name: /^PAY-12 / })).toBeNull()
    },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const MatchesKey = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByPlaceholderText("Set parent issue…"), "PAY-1")
        await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(3))
        for (const option of screen.getAllByRole("option")) await expect(option).toHaveTextContent(/^PAY-1/)
    },
})

export const MatchesTitle = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByPlaceholderText("Set parent issue…"), "invoices table")
        await waitFor(() => expect(screen.getByRole("option", { name: /^PAY-6 Add CSV export/ })).toBeVisible())
        await expect(screen.queryByRole("option", { name: /Login button/ })).toBeNull()
    },
})

export const NoMatch = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByPlaceholderText("Set parent issue…"), "zzz")
        await waitFor(() => expect(screen.getByText("No issues found")).toBeVisible())
    },
})

export const Empty = meta.story({
    args: { open: true, issues: [] },
    play: async () => {
        await waitFor(() => expect(screen.getByText("No issues found")).toBeVisible())
    },
})

export const EmptyDark = meta.story({ ...Empty.input, globals: { theme: "dark" } })

export const PicksWithKeyboard = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        const trigger = canvas.getByRole("button", { name: "Set parent" })

        await userEvent.tab()
        await expect(trigger).toHaveFocus()
        await userEvent.keyboard("{Enter}")
        await userEvent.keyboard("PAY-9")
        await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1))
        await userEvent.keyboard("{Enter}")

        await expect(args.onSelect).toHaveBeenCalledWith(issues[3]?.issue_id)
        await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "false"))
    },
})
