import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { FactsPanel, type FactsPanelProps } from "./FactsPanel"
import type { FactSearch } from "./fact-search"
import { LONG_FACT_TEXT, REPLACED_FACT_TEXT, sampleFacts } from "./facts-sample"

function Stateful({ search: initial, ...args }: FactsPanelProps) {
    const [search, setSearch] = useState<FactSearch>(initial)
    return <FactsPanel {...args} search={search} onSearchChange={setSearch} />
}

const openFilters = (canvas: { getByRole: (role: "button", options: { name: string }) => HTMLElement }) =>
    canvas.getByRole("button", { name: "Filters" })

const meta = preview.meta({
    title: "Blocks/Settings/FactsPanel",
    component: FactsPanel,
    render: (args) => <Stateful {...args} />,
    parameters: { layout: "padded" },
    args: {
        facts: sampleFacts,
        search: {},
        onSearchChange: fn(),
        onCreate: fn(async () => undefined),
        onUpdate: fn(async () => undefined),
        onDelete: fn(async () => undefined),
    },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("region", { name: "Decisions" })).toBeVisible()
        await expect(canvas.getByRole("region", { name: "Constraints" })).toBeVisible()
        await expect(canvas.getByLabelText("Pinned")).toBeVisible()
        await expect(canvas.queryByText(REPLACED_FACT_TEXT)).toBeNull()
    },
})

export const Empty = meta.story({
    args: { facts: [] },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("No facts yet")).toBeVisible()
        await expect(canvas.getByText("Agents and people add decisions here.")).toBeVisible()
    },
})

export const NoMatch = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Search facts" }), "zzz")
        await waitFor(() => expect(canvas.getByText("No matching facts")).toBeVisible())
        await userEvent.click(canvas.getByRole("button", { name: "Clear filters" }))
        await expect(canvas.getByRole("region", { name: "Decisions" })).toBeVisible()
    },
})

export const FilterByKind = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(openFilters(canvas))
        await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Kind" }), "risk")
        await expect(canvas.queryByRole("region", { name: "Decisions" })).toBeNull()
        await expect(canvas.getByRole("region", { name: "Risks" })).toBeVisible()
    },
})

export const PinnedOnly = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(openFilters(canvas))
        await userEvent.click(await screen.findByRole("switch", { name: "Pinned only" }))
        await expect(canvas.getAllByRole("button", { name: /^Actions for/ })).toHaveLength(1)
    },
})

export const ShowReplaced = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(openFilters(canvas))
        await userEvent.click(await screen.findByRole("switch", { name: "Show replaced" }))
        await expect(canvas.getByText(REPLACED_FACT_TEXT)).toBeVisible()
        await expect(canvas.getByText("Replaced")).toBeVisible()
    },
})

export const LongText = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText(LONG_FACT_TEXT)).toHaveAttribute("title", LONG_FACT_TEXT)
    },
})

export const Adding = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add fact" }))
        await userEvent.type(canvas.getByLabelText("New fact"), "Webhooks are signed{Enter}")
        await waitFor(() =>
            expect(args.onCreate).toHaveBeenCalledWith({ kind: "decision", text: "Webhooks are signed" }),
        )
    },
})

export const Editing = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Postgres is the only database." }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Edit" }))
        const input = await canvas.findByLabelText("Edit fact")
        await userEvent.clear(input)
        await userEvent.type(input, "Postgres 17 is the only database.{Enter}")
        await waitFor(() =>
            expect(args.onUpdate).toHaveBeenCalledWith(expect.any(String), {
                text: "Postgres 17 is the only database.",
            }),
        )
    },
})

export const Replacing = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(
            canvas.getByRole("button", { name: "Actions for Card payments retry 3 times, then fail." }),
        )
        await userEvent.click(await screen.findByRole("menuitem", { name: "Replace" }))
        const input = await canvas.findByLabelText("Replacement fact")
        await userEvent.clear(input)
        await userEvent.type(input, "Card payments retry 5 times.{Enter}")
        await waitFor(() =>
            expect(args.onCreate).toHaveBeenCalledWith({
                kind: "decision",
                text: "Card payments retry 5 times.",
                supersedes_fact_id: expect.any(String),
            }),
        )
    },
})

export const Deleting = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Postgres is the only database." }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Delete…" }))
        await userEvent.click(await screen.findByRole("button", { name: "Delete" }))
        await waitFor(() => expect(args.onDelete).toHaveBeenCalledTimes(1))
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
