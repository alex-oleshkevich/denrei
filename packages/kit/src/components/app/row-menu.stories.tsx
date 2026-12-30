import { ChevronDown, Copy, Shield, UserX } from "lucide-react"
import { type ComponentProps, useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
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

export const Open = meta.story({})

export const TextOnly = meta.story({
    args: {
        getActions: () => [
            { id: "copy-id", label: "Copy ID", onSelect },
            { id: "copy-link", label: "Copy link", onSelect },
            { type: "separator", id: "separator" },
            { id: "delete", label: "Delete", destructive: true, onSelect },
        ],
    },
})

export const WithShortcut = meta.story({
    args: { getActions: () => [{ id: "status", label: "Change status…", shortcut: <kbd>S</kbd>, onSelect }] },
})

/** A button that says which choice is on, with a short title over the sheet on phones. */
export const NamedButton = meta.story({
    args: {
        label: "Role, Member is chosen",
        title: "Role",
        className: "w-auto px-2",
        children: (
            <>
                Member
                <ChevronDown />
            </>
        ),
        getActions: () => roles.map((role) => ({ id: role, label: role, checked: role === "Member", onSelect })),
    },
})

export const LinkItem = meta.story({
    args: {
        getActions: () => [{ type: "link", id: "next", label: "Next", render: <Anchor href="/issues/MOB-3" /> }],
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
})

export const SelectsAction = meta.story({})

/** The only owner cannot be disabled. */
export const DisableUnavailable = meta.story({
    args: { getActions: () => memberActions("Owner", true) },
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
})

/** Opening the menu shows within one 120 Hz frame. */
export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})

/** Below 768 px the menu opens as a scrolling bottom sheet that keeps its groups. */
export const ItemsInOtherMenuMobile = meta.story({
    ...ItemsInOtherMenu.input,
    parameters: { layout: "fullscreen" },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
