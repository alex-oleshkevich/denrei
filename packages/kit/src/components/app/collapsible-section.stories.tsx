import { Plus } from "lucide-react"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { CollapsibleSection } from "./collapsible-section"

const storageKey = "story.collapsible-section.open"

const rows = (
    <ul className="text-fg-secondary text-ui">
        <li className="flex h-item items-center">Refresh tokens rotate on every use</li>
        <li className="flex h-item items-center">Sessions end on sign-out in every tab</li>
        <li className="flex h-item items-center">Expired links show a clear message</li>
    </ul>
)

const meta = preview.meta({
    title: "Components/Collapsible section",
    tags: ["autodocs"],
    component: CollapsibleSection,
    args: { title: "Checklist", storageKey, children: rows },
    parameters: { layout: "padded" },
    beforeEach: () => localStorage.removeItem(storageKey),
    render: (args) => (
        <div className="max-w-xl">
            <CollapsibleSection {...args} />
        </div>
    ),
})

export const Open = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Checklist" })).toHaveAttribute("aria-expanded", "true")
        await expect(canvas.getByText("Refresh tokens rotate on every use")).toBeVisible()
    },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const Closed = meta.story({
    beforeEach: () => localStorage.setItem(storageKey, "0"),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Checklist" })).toHaveAttribute("aria-expanded", "false")
        await expect(canvas.queryByText("Refresh tokens rotate on every use")).toBeNull()
    },
})

export const ForceOpen = meta.story({
    args: { forceOpen: true },
    beforeEach: () => localStorage.setItem(storageKey, "0"),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Checklist" })).toHaveAttribute("aria-expanded", "true")
        await expect(canvas.getByText("Refresh tokens rotate on every use")).toBeVisible()
        await expect(localStorage.getItem(storageKey)).toBe("0")
    },
})

export const ClosedDark = meta.story({ ...Closed.input, globals: { theme: "dark" } })

export const WithProgress = meta.story({
    args: { progress: { value: 1, max: 3 } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "1 of 3" })).toBeVisible()
        await expect(canvas.queryByText("1/3")).toBeNull()
    },
})

export const WithProgressDark = meta.story({ ...WithProgress.input, globals: { theme: "dark" } })

export const WithActions = meta.story({
    args: {
        progress: { value: 3, max: 3 },
        actions: (
            <Button variant="ghost" size="icon-sm" aria-label="Add item">
                <Plus />
            </Button>
        ),
    },
    play: async ({ canvas, userEvent }) => {
        const toggle = canvas.getByRole("button", { name: "Checklist 3 of 3" })
        const add = canvas.getByRole("button", { name: "Add item" })

        await userEvent.tab()
        await expect(toggle).toHaveFocus()
        await expect(getComputedStyle(add.parentElement as HTMLElement).opacity).toBe("1")

        await userEvent.keyboard("{Enter}")
        await expect(toggle).toHaveAttribute("aria-expanded", "false")
        await expect(localStorage.getItem(storageKey)).toBe("0")

        await userEvent.keyboard(" ")
        await expect(toggle).toHaveAttribute("aria-expanded", "true")
    },
})

export const WithActionsDark = meta.story({ ...WithActions.input, globals: { theme: "dark" } })

export const LongTitle = meta.story({
    args: {
        title: "Everything the release needs before it ships to every customer on every platform we support today",
        progress: { value: 2, max: 5 },
    },
})
