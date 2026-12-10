import { Ban, CircleCheck, Rocket, ShieldCheck } from "lucide-react"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { HUES } from "./initial-mark"
import { Chip, HueDot, type LabelData, LabelPill, LabelPills, Pill, PillList } from "./pills"

/** Metadata chip. Roles: Owner brand, the rest neutral. Statuses: Invited brand dot; Active and Disabled neutral with an icon. */
const meta = preview.meta({
    title: "Components/Pill",
    tags: ["autodocs"],
    component: Pill,
    args: { children: "Member" },
})

export const Default = meta.story({
    render: (args) => (
        <div className="w-80">
            <Pill {...args} />
        </div>
    ),
    play: async ({ canvas }) => {
        const pill = canvas.getByText("Member")
        await expect(pill.getBoundingClientRect().width).toBeLessThan(
            pill.parentElement?.getBoundingClientRect().width ?? 0,
        )
    },
})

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

export const DisabledChip = meta.story({
    render: () => <Chip icon={<Rocket />} label="Release" disabled />,
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Release" })).toBeDisabled()
    },
})

export const LabelPerHue = meta.story({
    render: () => (
        <div className="flex flex-wrap gap-1">
            {HUES.map((hue) => (
                <LabelPill key={hue} name={hue} hue={hue} />
            ))}
        </div>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByText("pink")).toBeVisible()
    },
})

export const HueDots = meta.story({
    render: () => (
        <div className="flex flex-col gap-1">
            {HUES.map((hue) => (
                <span key={hue} className="flex items-center gap-2 text-fg-secondary text-meta">
                    <HueDot hue={hue} />
                    {hue}
                </span>
            ))}
        </div>
    ),
})

export const LabelPerHueDark = meta.story({ ...LabelPerHue.input, globals: { theme: "dark" } })

export const LabelLongName = meta.story({
    render: () => <LabelPill name="Accessibility regression found during the quarterly audit" hue="purple" />,
    play: async ({ canvas }) => {
        const name = canvas.getByText(/Accessibility regression/)
        await expect(name.scrollWidth).toBeGreaterThan(name.clientWidth)
    },
})

const labelSet: LabelData[] = [
    { label_id: "l1", name: "Bug", hue: "red" },
    { label_id: "l2", name: "Frontend", hue: "blue" },
    { label_id: "l3", name: "Needs design review", hue: "purple" },
    { label_id: "l4", name: "Performance", hue: "amber" },
    { label_id: "l5", name: "Customer request from the enterprise pilot", hue: "teal" },
    { label_id: "l6", name: "Security", hue: "orange" },
]

/** Every label shows; the set wraps to new lines instead of hiding labels behind a count. */
export const LabelSet = meta.story({
    render: () => (
        <div className="max-w-xs">
            <LabelPills labels={labelSet} />
        </div>
    ),
    play: async ({ canvas }) => {
        for (const label of labelSet) await expect(canvas.getByText(label.name)).toBeVisible()
    },
})

export const LabelSetDark = meta.story({ ...LabelSet.input, globals: { theme: "dark" } })

/** One-line places such as list rows show the first two; the rest are read by screen readers only. */
export const LabelSetCapped = meta.story({
    render: () => <LabelPills labels={labelSet} max={2} />,
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Bug")).toBeVisible()
        await expect(canvas.getByText("Frontend")).toBeVisible()
        await expect(canvas.getByText(/Needs design review, Performance/)).toHaveClass("sr-only")
    },
})

export const LabelSetCappedDark = meta.story({ ...LabelSetCapped.input, globals: { theme: "dark" } })

export const LabelInsideChip = meta.story({
    render: () => (
        <Chip
            className="pl-1"
            label={
                <span className="flex items-center">
                    {labelSet.slice(0, 2).map((label) => (
                        <LabelPill
                            key={label.label_id}
                            name={label.name}
                            hue={label.hue}
                            className="border-0 bg-transparent px-1"
                        />
                    ))}
                </span>
            }
        />
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Bug Frontend" })).toBeVisible()
    },
})

const pillListItems = ["bug", "frontend", "needs-design-review", "performance"].map((text) => ({
    key: text,
    text,
    title: text,
}))

export const List = meta.story({
    render: () => (
        <div className="max-w-xs">
            <PillList items={pillListItems} />
        </div>
    ),
    play: async ({ canvas }) => {
        for (const item of pillListItems) await expect(canvas.getByText(item.text)).toBeVisible()
    },
})

export const ListDark = meta.story({ ...List.input, globals: { theme: "dark" } })

const longPillText = `model-${"x".repeat(100)}`
const longPillItems = [0, 1, 2].map((index) => ({
    key: `${index}`,
    text: `${longPillText}-${index}`,
    title: `${longPillText}-${index}`,
}))

export const ListLongContent = meta.story({
    render: () => (
        <div className="w-80 max-w-full">
            <PillList items={longPillItems} />
        </div>
    ),
    play: async ({ canvas }) => {
        const first = canvas.getByText(`${longPillText}-0`)
        await expect(first.scrollWidth).toBeGreaterThan(first.clientWidth)
        await expect(first.parentElement).toHaveAttribute("title", `${longPillText}-0`)
    },
})
