import { Copy, Shield, UserX } from "lucide-react"
import { expect, fn } from "storybook/test"
import type { PersonData } from "@/components/app/people"
import type { RowMenuAction } from "@/components/app/row-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, press, typeInto } from "@/test/perf"
import preview from "../../../../.storybook/preview"
import { MemberRow, MembersGroup, MembersToolbar } from "./member-rows"

const alex: PersonData = { name: "Alex Oleshkevich", hue: "indigo" }
const mira: PersonData = { name: "Mira Kowal", hue: "indigo" }
const codex: PersonData = { name: "Codex", hue: "indigo", agent: true }
const longName = "Maximilian Alexander Featherstonehaugh-Wolfeschlegelstein"
const longEmail = "maximilian.alexander.featherstonehaugh-wolfeschlegelstein@a-very-long-company-name.example.com"

const onSelect = fn()
const actions = (): RowMenuAction[] => [
    { id: "role", label: "Change role", icon: <Shield />, onSelect },
    { id: "copy-email", label: "Copy email", icon: <Copy />, onSelect },
    { id: "disable", label: "Disable member", icon: <UserX />, destructive: true, onSelect },
]

const rows = (
    <>
        <MemberRow
            person={alex}
            name={alex.name}
            description="alex@acme.dev"
            isCurrentUser
            memberRole="owner"
            status="active"
            joined="Mar 4"
            lastSeen={
                <>
                    <span className="size-1.5 rounded-full bg-brand" /> Online
                </>
            }
            getActions={actions}
        />
        <MemberRow
            person={mira}
            name={mira.name}
            description="mira@acme.dev"
            memberRole="admin"
            status="active"
            joined="Apr 12"
            lastSeen="2h"
            getActions={actions}
        />
        <MemberRow
            person={codex}
            name={codex.name}
            description="codex@agents.acme.dev"
            memberRole="member"
            status="active"
            joined="May 2"
            lastSeen="5m"
            getActions={actions}
        />
        <MemberRow
            person={{ name: "Noah Fischer", hue: "indigo" }}
            name="Noah Fischer"
            description="noah@acme.dev"
            isDisabled
            memberRole="member"
            status="disabled"
            joined="Jan 9"
            lastSeen="3w"
            getActions={actions}
        />
        <MemberRow
            name="omar@acme.dev"
            description="Invited 3d ago"
            inactive
            memberRole="member"
            status="invited"
            joined="Pending"
            lastSeen="—"
            getActions={actions}
        />
    </>
)

/** Members table of workspace settings: search toolbar, a group box with column captions, member rows. */
const meta = preview.meta({
    title: "Blocks/Members/Members table",
    component: MemberRow,
    decorators: [
        (Story) => (
            <div className="@container/panel flex max-w-4xl flex-col p-6">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    render: () => (
        <>
            <MembersToolbar query="" onQueryChange={fn()}>
                <button type="button" className="ml-auto text-ui">
                    Invite
                </button>
            </MembersToolbar>
            <MembersGroup title="Members" header>
                {rows}
            </MembersGroup>
        </>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByText("omar@acme.dev")).toBeVisible()
        await expect(canvas.getByText("(you)")).toBeVisible()
        await expect(canvas.getByText("(deleted)")).toBeVisible()
    },
})

export const Dark = meta.story({ ...Default.input, globals: { theme: "dark" } })

export const Mobile = meta.story({
    ...Default.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const Empty = meta.story({
    render: () => (
        <>
            <MembersToolbar query="zzz" onQueryChange={fn()}>
                {null}
            </MembersToolbar>
            <MembersGroup title="Members" header>
                <p className="p-4 text-fg-tertiary text-ui">No members match "zzz".</p>
            </MembersGroup>
        </>
    ),
})

export const Loading = meta.story({
    render: () => (
        <MembersGroup title="Members" header>
            {[0, 1, 2].map((row) => (
                <div key={row} className="flex min-h-14 items-center gap-3 p-4">
                    <Skeleton className="size-5 rounded-full" />
                    <Skeleton className="h-4 w-40" />
                </div>
            ))}
        </MembersGroup>
    ),
})

export const ErrorState = meta.story({
    name: "Error",
    render: () => (
        <MembersGroup title="Members" header>
            <p role="alert" className="p-4 text-error text-ui">
                Could not load members. Try again.
            </p>
        </MembersGroup>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("alert")).toBeVisible()
    },
})

export const LongContent = meta.story({
    render: () => (
        <MembersGroup title="Members" header>
            <MemberRow
                person={mira}
                name={longName}
                description={longEmail}
                inactive
                memberRole="member"
                status="active"
                joined="Apr 12"
                lastSeen="2h"
                getActions={actions}
            />
        </MembersGroup>
    ),
})

export const LongContentDark = meta.story({ ...LongContent.input, globals: { theme: "dark" } })

/** Opening the row menu shows within one 120 Hz frame. */
export const PerfMenu = meta.story({
    tags: ["perf", "!dev"],
    ...Default.input,
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Actions for Mira Kowal" })
        const p95 = await p95ToFrameReady({
            prepare: () => {
                if (trigger.getAttribute("aria-expanded") === "true") press(trigger)
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

/** A keystroke in the search field reaches the next frame within one 120 Hz frame. */
export const PerfSearch = meta.story({
    tags: ["perf", "!dev"],
    ...Default.input,
    play: async ({ canvas }) => {
        const input = (await canvas.findByRole("textbox", { name: "Search members" })) as HTMLInputElement
        const p95 = await p95ToFrameReady({ run: () => typeInto(input, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
