import { ShieldCheck } from "lucide-react"
import preview from "../../../.storybook/preview"
import { Pill } from "./pills"

/** Metadata chip. Member roles and statuses: Owner brand, Invited brand with dot, Disabled danger with dot, the rest neutral. */
const meta = preview.meta({
    title: "Components/App/Pills",
    component: Pill,
    args: { children: "Member" },
})

export const Default = meta.story()

export const Brand = meta.story({ args: { tone: "brand", children: "Owner", icon: <ShieldCheck /> } })

export const InvitedDot = meta.story({ args: { tone: "brand", dot: true, children: "Invited" } })

export const DisabledDot = meta.story({ args: { tone: "danger", dot: true, children: "Disabled" } })

/** One member row's chips, side by side, so tone differences are visible in both themes. */
export const MemberRow = meta.story({
    render: () => (
        <div className="flex flex-wrap items-center gap-2">
            <span className="text-fg-primary text-ui">Priya Raman (deleted)</span>
            <Pill icon={<ShieldCheck />} tone="brand">
                Owner
            </Pill>
            <Pill>Admin</Pill>
            <Pill dot tone="brand">
                Invited
            </Pill>
            <Pill dot tone="danger">
                Disabled
            </Pill>
        </div>
    ),
})

/** Long text stays on one line inside a narrow container; the parent decides truncation. */
export const LongContent = meta.story({
    args: { children: "Billing and compliance administrator for the Northwind Traders EMEA workspace" },
    render: (args) => (
        <div className="w-64 overflow-hidden">
            <Pill {...args} />
        </div>
    ),
})
