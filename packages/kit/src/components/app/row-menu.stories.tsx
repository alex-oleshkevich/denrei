import { Copy, Shield, UserX } from "lucide-react"
import { type ComponentProps, useState } from "react"
import { expect, fn, waitFor, within } from "storybook/test"
import preview from "../../../.storybook/preview"
import { OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "../../test/perf"
import { Button } from "../ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "../ui/dropdown-menu"
import { RowMenu, type RowMenuAction, RowMenuItems } from "./row-menu"

const Anchor = (props: ComponentProps<"a">) => <a {...props} />

const onSelect = fn()

const roles = ["Owner", "Admin", "Member"]

/** Actions of one member row: change role, copy email, disable (never delete). */
const memberActions = (currentRole: string, disabled = false): RowMenuAction[] => [
    {
        type: "submenu",
        id: "role",
        label: "Change role",
        icon: <Shield />,
        items: roles.map((role) => ({ id: role, label: role, checked: role === currentRole, onSelect })),
    },
    { id: "copy-email", label: "Copy email", icon: <Copy />, onSelect },
    { type: "separator", id: "separator" },
    { id: "disable", label: "Disable member", icon: <UserX />, destructive: true, disabled, onSelect },
]

/** Overflow menu of a list row. Items are built only while it is open. */
const meta = preview.meta({
    title: "Components/Row menu",
    tags: ["autodocs"],
    component: RowMenu,
    args: { getActions: () => memberActions("Member"), label: "Member actions" },
    decorators: [
        (Story) => (
            <div className="flex h-64 w-80 justify-end">
                <Story />
            </div>
        ),
    ],
})

export const Closed = meta.story()

export const Open = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Member actions" }))
        const item = await within(document.body).findByRole("menuitem", { name: "Copy email" })
        await waitFor(() => expect(item).toBeVisible())
        await expect(within(document.body).getByRole("menuitem", { name: "Change role" })).toBeVisible()
    },
})

export const TextOnly = meta.story({
    args: {
        getActions: () => [
            { id: "copy-id", label: "Copy ID", onSelect },
            { id: "copy-link", label: "Copy link", onSelect },
            { type: "separator", id: "separator" },
            { id: "delete", label: "Delete", destructive: true, onSelect },
        ],
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Member actions" }))
        const item = await within(document.body).findByRole("menuitem", { name: "Copy ID" })
        await waitFor(() => expect(item).toBeVisible())
        await expect(item.querySelector("span.grid")).toBeNull()
    },
})

export const WithShortcut = meta.story({
    args: { getActions: () => [{ id: "status", label: "Change status…", shortcut: <kbd>S</kbd>, onSelect }] },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Member actions" }))
        const item = await within(document.body).findByRole("menuitem", { name: /Change status/ })
        await expect(within(item).getByText("S")).toBeVisible()
    },
})

export const LinkItem = meta.story({
    args: {
        getActions: () => [{ type: "link", id: "next", label: "Next", render: <Anchor href="/issues/MOB-3" /> }],
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Member actions" }))
        const item = await within(document.body).findByRole("menuitem", { name: "Next" })
        await expect(item).toHaveAttribute("href", "/issues/MOB-3")
        await expect(item.querySelector("span.grid")).toBeNull()
    },
})

export const ItemsInOtherMenu = meta.story({
    render: () => (
        <DropdownMenu defaultOpen>
            <DropdownMenuTrigger render={<Button variant="outline" />}>Send options</DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-56">
                <RowMenuItems actions={memberActions("Member")} onChoose={() => undefined} />
            </DropdownMenuContent>
        </DropdownMenu>
    ),
    play: async () => {
        await expect(await within(document.body).findByRole("menuitem", { name: "Copy email" })).toBeVisible()
    },
})

export const SelectsAction = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Member actions" }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Copy email" }))
        await expect(onSelect).toHaveBeenCalled()
    },
})

/** The only owner cannot be disabled. */
export const DisableUnavailable = meta.story({
    args: { getActions: () => memberActions("Owner", true) },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Member actions" }))
        await expect(await within(document.body).findByRole("menuitem", { name: "Disable member" })).toHaveAttribute(
            "aria-disabled",
            "true",
        )
    },
})

/** A label that would overflow the menu is truncated. */
export const LongLabel = meta.story({
    args: {
        getActions: () => [
            {
                id: "copy-email",
                label: "Copy email address of avery.long-surname-with-hyphen@a-very-long-company-name.example.com",
                icon: <Copy />,
                onSelect,
            },
        ],
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Member actions" }))
        const label = (await within(document.body).findByRole("menuitem")).querySelector("span.truncate")
        await expect(label?.scrollWidth).toBeGreaterThan(label?.clientWidth ?? 0)
    },
})

type RenameInPlaceProps = { label: string }

function RenameInPlace({ label }: RenameInPlaceProps) {
    const [isRenaming, setRenaming] = useState(false)
    const getActions = (): RowMenuAction[] => [
        { id: "rename", label: "Rename", movesFocus: true, onSelect: () => setRenaming(true) },
    ]

    return (
        <div className="flex items-start gap-2">
            {/* biome-ignore lint/a11y/noAutofocus: the field opens because the person chose Rename */}
            {isRenaming && <input autoFocus aria-label="Name" className="h-control rounded-lg border px-2" />}
            <RowMenu label={label} getActions={getActions} />
        </div>
    )
}

/** An item that opens a field of its own keeps focus there after the menu closes. */
export const MovesFocus = meta.story({
    render: (args) => <RenameInPlace label={args.label ?? "Member actions"} />,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Member actions" }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Rename" }))
        await waitFor(() => expect(within(document.body).queryByRole("menu")).toBeNull())
        await expect(canvas.getByRole("textbox", { name: "Name" })).toHaveFocus()
    },
})

/** Opening the menu shows within one 120 Hz frame. */
export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Member actions" })
        const p95 = await p95ToFrameReady({
            // Base UI ignores a bare click outside; closing takes the trigger's own press.
            prepare: () => {
                if (trigger.getAttribute("aria-expanded") === "true") press(trigger)
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})
