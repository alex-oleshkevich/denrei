import { ChevronLeft, ChevronRight, CircleCheck, CircleSlash, Plus } from "lucide-react"
import { type ComponentProps, useState } from "react"
import { expect, screen, waitFor, within } from "storybook/test"
import preview from "../../../.storybook/preview"
import { OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "../../test/perf"
import { Button } from "../ui/button"
import { PropGroup, PropRow } from "./properties"
import {
    CollapsibleLabel,
    type HeaderAction,
    HeaderActions,
    ResponsiveTabs,
    RowColumn,
    SplitView,
    type TabItem,
    TabPills,
} from "./responsive"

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

const Split = ({ summary, storageKey }: { summary?: string; storageKey?: string }) => (
    <div className="@container/panel flex h-[480px] w-[1100px] max-w-full">
        <SplitView
            {...splitArgs}
            storageKey={storageKey ?? splitArgs.storageKey}
            asideSummary={summary && <span>{summary}</span>}
        />
    </div>
)

export const SplitDefault = meta.story({ render: () => <Split /> })

export const SplitCollapsible = meta.story({
    render: () => <Split storageKey="story.split-view.collapsible" />,
    beforeEach: () => localStorage.removeItem("story.split-view.collapsible.wide"),
    play: async ({ canvas, userEvent }) => {
        const aside = canvas.getByRole("complementary", { name: "Properties" })
        await expect(canvas.getByText("Backlog")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Hide Properties" }))
        await expect(canvas.queryByText("Backlog")).not.toBeVisible()
        await expect(aside.getBoundingClientRect().width).toBeLessThan(60)
        await userEvent.click(canvas.getByRole("button", { name: "Show Properties" }))
        await expect(canvas.getByText("Backlog")).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Hide Properties" })).toBeVisible()
    },
})

export const SplitCollapsed = meta.story({
    render: () => <Split storageKey="story.split-view.collapsed" />,
    beforeEach: () => localStorage.setItem("story.split-view.collapsed.wide", "0"),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Show Properties" })).toBeVisible()
        await expect(canvas.queryByText("Backlog")).not.toBeVisible()
    },
})

export const SplitCollapsedDark = meta.story({ ...SplitCollapsed.input, play: undefined, globals: { theme: "dark" } })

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

const FILL_ROWS = 40
const FILL_ASIDE_ROWS = 30
const rows = (count: number) => Array.from({ length: count }, (_, index) => index + 1)

const FillHeight = ({ storageKey }: { storageKey: string }) => (
    <div className="@container/panel flex h-[600px] w-full max-w-[1100px] flex-col" data-testid="fill">
        <SplitView
            fillHeight
            asideFirstWhenStacked
            asideLabel="Details"
            storageKey={storageKey}
            asideSummary={<span>Running</span>}
            aside={
                <PropGroup title="Properties">
                    {rows(FILL_ASIDE_ROWS).map((row) => (
                        <PropRow key={row} icon={<span className="size-3.5 rounded-full bg-fg-quaternary" />}>
                            Property {row}
                        </PropRow>
                    ))}
                </PropGroup>
            }
            main={
                <>
                    <div role="log" aria-label="Chat" className="min-h-0 flex-1 overflow-auto p-4 text-ui">
                        <Button variant="ghost">Open tool call</Button>
                        {rows(FILL_ROWS).map((row) => (
                            <p key={row} className="py-1 text-fg-secondary">
                                Message {row}
                            </p>
                        ))}
                    </div>
                    <div className="shrink-0 border-line-secondary border-t p-4 text-fg-primary text-ui">Composer</div>
                </>
            }
        />
    </div>
)

const expectChatScrollsAboveComposer = async (canvas: ReturnType<typeof within>) => {
    const chat = canvas.getByRole("log")
    await expect(chat.scrollHeight).toBeGreaterThan(chat.clientHeight)
    const frame = canvas.getByTestId("fill").getBoundingClientRect()
    await expect(canvas.getByText("Composer").getBoundingClientRect().bottom).toBeLessThanOrEqual(frame.bottom)
}

export const FillHeightWide = meta.story({
    render: () => <FillHeight storageKey="story.fill-height.wide" />,
    beforeEach: () => localStorage.removeItem("story.fill-height.wide.wide"),
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Property 1")).toBeVisible()
        await expectChatScrollsAboveComposer(canvas)
    },
})

export const FillHeightStacked = meta.story({
    decorators: [
        (Story) => (
            <div className="w-[375px] max-w-full">
                <Story />
            </div>
        ),
    ],
    render: () => <FillHeight storageKey="story.fill-height.stacked" />,
    beforeEach: () => localStorage.removeItem("story.fill-height.stacked"),
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Details/ }))
        const asideBody = canvas.getByText("Property 1").closest(".overflow-auto") as HTMLElement
        await expect(asideBody.getBoundingClientRect().height).toBeLessThanOrEqual(window.innerHeight / 2)
        await expect(asideBody.scrollHeight).toBeGreaterThan(asideBody.clientHeight)
        await expectChatScrollsAboveComposer(canvas)
    },
})

export const FillHeightStackedDark = meta.story({
    ...FillHeightStacked.input,
    play: undefined,
    globals: { theme: "dark" },
})

export const FillHeightWideDark = meta.story({ ...FillHeightWide.input, play: undefined, globals: { theme: "dark" } })

const tabItems: readonly TabItem<string>[] = [
    { value: "all", label: "All issues" },
    { value: "active", label: "Active" },
    { value: "backlog", label: "Backlog" },
]

const longTabItems: readonly TabItem<string>[] = [
    { value: "all", label: "All issues across every project in the workspace" },
    { value: "active", label: "Active and currently being worked on by agents" },
    { value: "backlog", label: "Backlog" },
]

function Tabs({ items, width }: { items: readonly TabItem<string>[]; width: number }) {
    const [value, setValue] = useState("all")
    return (
        <Panel width={width}>
            <div className="flex h-toolbar items-center px-4">
                <ResponsiveTabs items={items} value={value} onChange={setValue} aria-label="Issue view" />
            </div>
        </Panel>
    )
}

export const TabsWide = meta.story({
    render: () => <Tabs items={tabItems} width={1100} />,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("tab", { name: "Active" }))
        await expect(canvas.getByRole("tab", { name: "Active" })).toHaveAttribute("aria-selected", "true")
    },
})

export const TabsKeyboard = meta.story({
    render: () => <Tabs items={tabItems} width={1100} />,
    play: async ({ canvas, userEvent }) => {
        canvas.getByRole("tab", { name: "All issues" }).focus()
        await userEvent.keyboard("{ArrowRight}")
        await expect(canvas.getByRole("tab", { name: "Active" })).toHaveFocus()
        await userEvent.keyboard("{End}")
        await expect(canvas.getByRole("tab", { name: "Backlog" })).toHaveAttribute("aria-selected", "true")
        await userEvent.keyboard("{ArrowRight}")
        await expect(canvas.getByRole("tab", { name: "All issues" })).toHaveFocus()
        await userEvent.keyboard("{Home}")
        await expect(canvas.getByRole("tab", { name: "All issues" })).toHaveAttribute("aria-selected", "true")
    },
})

export const TabsNarrowMenu = meta.story({
    render: () => <Tabs items={tabItems} width={360} />,
    play: async ({ canvas, userEvent }) => {
        await expect(canvas.queryByRole("tab")).toBeNull()
        await userEvent.click(canvas.getByRole("button", { name: /Issue view/ }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Backlog" }))
        await expect(canvas.getByRole("button", { name: /Issue view/ })).toHaveTextContent("Backlog")
    },
})

export const TabsLongLabels = meta.story({ render: () => <Tabs items={longTabItems} width={1100} /> })

export const TabsLongLabelsNarrow = meta.story({ render: () => <Tabs items={longTabItems} width={360} /> })

export const TabsWideDark = meta.story({ ...TabsWide.input, play: undefined, globals: { theme: "dark" } })

export const TabsNarrowDark = meta.story({ ...TabsNarrowMenu.input, play: undefined, globals: { theme: "dark" } })

function Pills({ width }: { width: number }) {
    const [value, setValue] = useState("all")
    return (
        <div style={{ width }} className="p-4">
            <TabPills items={tabItems} value={value} onChange={setValue} aria-label="Issue view" />
        </div>
    )
}

export const PillsDefault = meta.story({
    render: () => <Pills width={600} />,
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("tab", { name: "Active" }))
        await expect(canvas.getByRole("tab", { name: "Active" })).toHaveAttribute("aria-selected", "true")
    },
})

export const PillsKeyboard = meta.story({
    render: () => <Pills width={600} />,
    play: async ({ canvas, userEvent }) => {
        canvas.getByRole("tab", { name: "All issues" }).focus()
        await userEvent.keyboard("{ArrowRight}")
        await expect(canvas.getByRole("tab", { name: "Active" })).toHaveFocus()
        await userEvent.keyboard("{End}")
        await expect(canvas.getByRole("tab", { name: "Backlog" })).toHaveAttribute("aria-selected", "true")
        await userEvent.keyboard("{Home}")
        await expect(canvas.getByRole("tab", { name: "All issues" })).toHaveAttribute("aria-selected", "true")
    },
})

export const PillsNarrow = meta.story({ render: () => <Pills width={360} /> })

export const PillsDark = meta.story({ render: () => <Pills width={600} />, globals: { theme: "dark" } })

function NewButton({ width }: { width: number }) {
    return (
        <Panel width={width}>
            <div className="flex h-toolbar items-center justify-end px-4">
                <Button variant="ghost">
                    <Plus />
                    <CollapsibleLabel>New issue</CollapsibleLabel>
                </Button>
            </div>
        </Panel>
    )
}

export const CollapsibleLabelWide = meta.story({
    render: () => <NewButton width={1100} />,
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "New issue" })).toBeVisible()
        await expect(canvas.getByText("New issue")).toBeVisible()
    },
})

export const CollapsibleLabelNarrow = meta.story({
    render: () => <NewButton width={360} />,
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "New issue" })).toBeVisible()
        await expect(canvas.getByText("New issue").getBoundingClientRect().width).toBeLessThanOrEqual(1)
    },
})

const Anchor = (props: ComponentProps<"a">) => <a {...props} />

const neighbors: HeaderAction[] = [
    { id: "previous", label: "Previous", icon: <ChevronLeft />, render: <Anchor href="/issues/MOB-1" /> },
    { id: "next", label: "Next", icon: <ChevronRight />, render: <Anchor href="/issues/MOB-3" /> },
]

function Actions({ width, withMenu }: { width: number; withMenu?: boolean }) {
    return (
        <Panel width={width}>
            <div className="flex h-toolbar items-center justify-end px-4">
                <HeaderActions
                    secondary={neighbors}
                    menu={withMenu ? [{ id: "delete", label: "Delete", destructive: true, onSelect: () => {} }] : []}
                    primary={
                        <Button variant="ghost">
                            <Plus />
                            <CollapsibleLabel>New issue</CollapsibleLabel>
                        </Button>
                    }
                />
            </div>
        </Panel>
    )
}

const inlineLinks = async (canvas: ReturnType<typeof within>) => {
    await expect(canvas.getByRole("link", { name: "Previous" })).toHaveAttribute("href", "/issues/MOB-1")
    await expect(canvas.getByRole("link", { name: "Next" })).toHaveAttribute("href", "/issues/MOB-3")
}

const openFolded = async (canvas: ReturnType<typeof within>, userEvent: { click: (e: Element) => Promise<void> }) => {
    await userEvent.click(canvas.getByRole("button", { name: "More actions", hidden: false }))
    const next = await within(document.body).findByRole("menuitem", { name: "Next" })
    await waitFor(() => expect(next).toBeVisible())
    return next
}

export const HeaderActionsDesktop = meta.story({
    render: () => <Actions width={1100} />,
    play: async ({ canvas }) => {
        await inlineLinks(canvas)
        await expect(canvas.queryByRole("button", { name: "More actions" })).toBeNull()
    },
})

export const HeaderActionsTablet = meta.story({
    render: () => <Actions width={700} />,
    play: async ({ canvas }) => inlineLinks(canvas),
})

export const HeaderActionsMobile = meta.story({
    render: () => <Actions width={360} />,
    play: async ({ canvas, userEvent }) => {
        await expect(canvas.queryByRole("link", { name: "Previous" })).toBeNull()
        const next = await openFolded(canvas, userEvent)
        await expect(next).toHaveAttribute("href", "/issues/MOB-3")
        await expect(within(document.body).getByRole("menuitem", { name: "Previous" })).toHaveAttribute(
            "href",
            "/issues/MOB-1",
        )
        await expect(next.querySelector("svg")).toBeNull()
    },
})

export const HeaderActionsWithMenuDesktop = meta.story({
    render: () => <Actions width={1100} withMenu />,
    play: async ({ canvas, userEvent }) => {
        await inlineLinks(canvas)
        await userEvent.click(canvas.getByRole("button", { name: "More actions" }))
        const item = await within(document.body).findByRole("menuitem", { name: "Delete" })
        await waitFor(() => expect(item).toBeVisible())
        await expect(within(document.body).queryByRole("menuitem", { name: "Next" })).toBeNull()
    },
})

export const HeaderActionsWithMenuMobile = meta.story({
    render: () => <Actions width={360} withMenu />,
    play: async ({ canvas, userEvent }) => {
        await openFolded(canvas, userEvent)
        const body = within(document.body)
        await expect(body.getByRole("menuitem", { name: "Previous" })).toHaveAttribute("href", "/issues/MOB-1")
        await expect(body.getByRole("separator")).toBeVisible()
        await expect(body.getByRole("menuitem", { name: "Delete" })).toBeVisible()
    },
})

export const HeaderActionsDark = meta.story({
    ...HeaderActionsWithMenuDesktop.input,
    play: undefined,
    globals: { theme: "dark" },
})

export const HeaderActionsMobileDark = meta.story({
    ...HeaderActionsWithMenuMobile.input,
    play: undefined,
    globals: { theme: "dark" },
})

/** Opening the folded menu shows within one 60 Hz frame. */
export const HeaderActionsPerf = meta.story({
    tags: ["perf", "!dev"],
    render: () => <Actions width={360} withMenu />,
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "More actions" })
        const p95 = await p95ToFrameReady({
            prepare: () => {
                if (trigger.getAttribute("aria-expanded") === "true") press(trigger)
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})
