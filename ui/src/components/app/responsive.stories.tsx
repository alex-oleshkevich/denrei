import { CircleCheck, CircleSlash } from "lucide-react"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PropGroup, PropRow } from "./properties"
import { RowColumn, SplitView } from "./responsive"

type MemberSample = { name: string; email: string; role: string; status: "Active" | "Disabled"; joined: string }

const members: MemberSample[] = [
    { name: "Ada Lovelace", email: "ada@example.com", role: "Owner", status: "Active", joined: "Jan 4, 2026" },
    {
        name: "Grace Hopper (deleted)",
        email: "grace@example.com",
        role: "Member",
        status: "Disabled",
        joined: "Feb 11, 2026",
    },
    {
        name: "Maximilian Alexander Featherstonehaugh-Wolfeschlegelstein (deleted)",
        email: "maximilian.alexander.featherstonehaugh-wolfeschlegelstein@a-very-long-company-domain.example.com",
        role: "Admin",
        status: "Active",
        joined: "Mar 30, 2026",
    },
]

/** A member row: the name always stays; email, role and the date columns drop out as the panel narrows. */
function MemberRows({ rows }: { rows: MemberSample[] }) {
    return (
        <div className="flex flex-col gap-1 p-2">
            {rows.map((member) => (
                <div key={member.email} className="flex h-9 items-center gap-3 rounded-lg px-3 text-ui hover:bg-accent">
                    <span className="truncate font-medium text-fg-primary">{member.name}</span>
                    <span className="ml-auto flex shrink-0 items-center gap-3 text-fg-secondary text-meta">
                        <RowColumn priority={4}>
                            <span className="max-w-48 truncate">{member.email}</span>
                        </RowColumn>
                        <RowColumn priority={3}>
                            <span>{member.joined}</span>
                        </RowColumn>
                        <RowColumn priority={2}>
                            <span>{member.role}</span>
                        </RowColumn>
                        <span className="flex items-center gap-1">
                            {member.status === "Active" ? (
                                <CircleCheck className="size-3.5" />
                            ) : (
                                <CircleSlash className="size-3.5" />
                            )}
                            {member.status}
                        </span>
                    </span>
                </div>
            ))}
        </div>
    )
}

/** A fixed-width panel, so one story shows each breakpoint whatever the Storybook viewport is. */
function Panel({ width, children }: { width: number; children: React.ReactNode }) {
    return (
        <div className="@container/panel overflow-hidden rounded-lg border border-line-secondary" style={{ width }}>
            {children}
        </div>
    )
}

const meta = preview.meta({
    title: "Layout/Row column",
    tags: ["autodocs"],
    component: RowColumn,
    args: { priority: 1, children: null },
})

/** p4 and p3 and p2 all show: email, joined date and role. */
export const Wide = meta.story({
    render: () => (
        <Panel width={1100}>
            <MemberRows rows={members} />
        </Panel>
    ),
})

/** Below 768px the joined date drops out. */
export const Medium = meta.story({
    render: () => (
        <Panel width={700}>
            <MemberRows rows={members} />
        </Panel>
    ),
})

/** Below 576px only the name and status remain. */
export const Narrow = meta.story({
    render: () => (
        <Panel width={360}>
            <MemberRows rows={members} />
        </Panel>
    ),
})

export const WideDark = meta.story({ ...Wide.input, globals: { theme: "dark" } })

export const NarrowDark = meta.story({ ...Narrow.input, globals: { theme: "dark" } })

const splitArgs = {
    main: <p className="p-6 text-fg-secondary text-ui">Main content</p>,
    aside: (
        <PropGroup title="Properties">
            <PropRow icon={<span className="size-3.5 rounded-full bg-fg-quaternary" />}>Backlog</PropRow>
        </PropGroup>
    ),
    asideLabel: "Properties",
    storageKey: "story.split-view",
}

const Split = ({ summary }: { summary?: string }) => (
    <div className="@container/panel flex h-[480px]">
        <SplitView {...splitArgs} asideSummary={summary && <span>{summary}</span>} />
    </div>
)

export const SplitDefault = meta.story({ render: () => <Split /> })

export const SplitStacked = meta.story({
    decorators: [
        (Story) => (
            <div className="w-[375px]">
                <Story />
            </div>
        ),
    ],
    render: () => <Split summary="Backlog" />,
    play: async ({ canvas, userEvent }) => {
        const toggle = canvas.getByRole("button", { name: /Properties/ })
        await expect(toggle).toHaveAttribute("aria-expanded", "false")
        await userEvent.click(toggle)
        await expect(toggle).toHaveAttribute("aria-expanded", "true")
    },
})

export const SplitStackedDark = meta.story({ ...SplitStacked.input, play: undefined, globals: { theme: "dark" } })
