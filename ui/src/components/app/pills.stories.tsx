import { Ban, CircleCheck, Rocket, ShieldCheck } from "lucide-react"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Chip, Pill } from "./pills"

/** Metadata chip. Roles: Owner brand, the rest neutral. Statuses: Invited brand dot; Active and Disabled neutral with an icon. */
const meta = preview.meta({
    title: "Components/Pill",
    tags: ["autodocs"],
    component: Pill,
    args: { children: "Member" },
})

export const Default = meta.story()

export const Brand = meta.story({ args: { tone: "brand", children: "Owner", icon: <ShieldCheck /> } })

export const InvitedDot = meta.story({ args: { tone: "brand", dot: true, children: "Invited" } })

export const DisabledIcon = meta.story({ args: { icon: <Ban />, children: "Disabled" } })

const memberChips = [
    {
        name: "Alex Morgan",
        role: (
            <Pill icon={<ShieldCheck />} tone="brand">
                Owner
            </Pill>
        ),
        status: <Pill icon={<CircleCheck />}>Active</Pill>,
    },
    {
        name: "Priya Raman",
        role: <Pill>Admin</Pill>,
        status: (
            <Pill dot tone="brand">
                Invited
            </Pill>
        ),
    },
    { name: "Sam Ortiz (deleted)", role: <Pill>Member</Pill>, status: <Pill icon={<Ban />}>Disabled</Pill> },
]

/** One role and one status per member, as in the members table, so tones compare in both themes. */
export const MemberChips = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Owner")).toBeVisible()
        await expect(canvas.getByText("Invited")).toBeVisible()
        await expect(canvas.getByText("Disabled")).toBeVisible()
    },
    render: () => (
        <div className="flex flex-col gap-2">
            {memberChips.map((row) => (
                <div key={row.name} className="flex items-center gap-2">
                    <span className="w-44 text-fg-primary text-ui">{row.name}</span>
                    {row.role}
                    {row.status}
                </div>
            ))}
        </div>
    ),
})

export const Dark = meta.story({ ...MemberChips.input, globals: { theme: "dark" } })

/** Long text stays on one line inside a narrow container; the parent decides truncation. */
export const LongContent = meta.story({
    args: { children: "Billing and compliance administrator for the Northwind Traders EMEA workspace" },
    render: (args) => (
        <div className="w-64 overflow-hidden">
            <Pill {...args} />
        </div>
    ),
})

export const PropertyChip = meta.story({
    render: () => (
        <div className="flex max-w-xs flex-wrap items-center gap-1.5">
            <Chip icon={<Rocket />} label="Release" />
            <Chip label="A property value with a very long name that truncates" />
        </div>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Release" })).toBeVisible()
    },
})
