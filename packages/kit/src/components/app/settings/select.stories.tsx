import { useState } from "react"
import { expect, screen, waitFor } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "../../../test/perf"
import { OptionSelect, type SelectOption } from "./select"

const options: SelectOption<string>[] = [
    { value: "all", label: "All" },
    { value: "active", label: "Active" },
    { value: "backlog", label: "Backlog" },
]

const longOptions: SelectOption<string>[] = Array.from({ length: 24 }, (_, index) => ({
    value: `option-${index}`,
    label: `Option number ${index + 1} with a label long enough to be cut off by the trigger`,
}))

function Controlled({ options: items, ...props }: Partial<Parameters<typeof OptionSelect<string>>[0]>) {
    const [value, setValue] = useState((items ?? options)[0]?.value ?? "")
    return <OptionSelect label="Status" {...props} options={items ?? options} value={value} onChange={setValue} />
}

const meta = preview.meta({
    title: "Components/Option select",
    tags: ["autodocs"],
    component: OptionSelect<string>,
    args: { label: "Status", options, value: "all", onChange: () => undefined },
    render: (args) => (
        <div className="h-72 w-64">
            <Controlled {...args} />
        </div>
    ),
})

export const Closed = meta.story()

export const Open = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Status: All" }))
        await waitFor(() => expect(screen.getByRole("option", { name: "Backlog" })).toBeVisible())
        await userEvent.click(screen.getByRole("option", { name: "Backlog" }))
        await expect(canvas.getByRole("button", { name: "Status: Backlog" })).toBeVisible()
    },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const Keyboard = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.tab()
        await userEvent.keyboard("{Enter}")
        await waitFor(() => expect(screen.getByRole("option", { name: "Active" })).toBeVisible())
        await userEvent.keyboard("{ArrowDown}{Enter}")
        await waitFor(() => expect(canvas.getByRole("button", { name: "Status: Active" })).toHaveFocus())
    },
})

export const LongOptions = meta.story({
    args: { options: longOptions, value: longOptions[0]?.value },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Status:/ }))
        await waitFor(() => expect(screen.getByRole("combobox")).toBeVisible())
    },
})

export const Disabled = meta.story({
    args: { disabled: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Status: All" })).toBeDisabled()
    },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Status: All" })
        const p95 = await p95ToFrameReady({
            prepare: () => {
                if (trigger.getAttribute("aria-expanded") === "true") press(trigger)
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

const describedOptions: SelectOption<string>[] = [
    { value: "admin", label: "Admin", description: "Manage members, billing and settings" },
    { value: "member", label: "Member", description: "Full access to projects" },
]

export const WithDescriptions = meta.story({
    args: { label: "Role", options: describedOptions, value: "member" },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Role: Admin" }))
        await waitFor(() => expect(screen.getByText("Manage members, billing and settings")).toBeVisible())
    },
})
