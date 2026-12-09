import { INTERACTION_BUDGET_MS, p95ToFrameReady, typeInto } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { MemoriesPanel, type MemoriesPanelProps } from "./MemoriesPanel"
import { LONG_MEMORY_TEXT, manyMemories, REPLACED_MEMORY_TEXT, sampleMemories } from "./memories-sample"
import type { MemorySearch } from "./memory-search"

function Stateful({ search: initial, ...args }: MemoriesPanelProps) {
    const [search, setSearch] = useState<MemorySearch>(initial)
    return <MemoriesPanel {...args} search={search} onSearchChange={setSearch} />
}

const openFilters = (canvas: { getByRole: (role: "button", options: { name: string }) => HTMLElement }) =>
    canvas.getByRole("button", { name: "Filters" })

const meta = preview.meta({
    title: "Blocks/Settings/MemoriesPanel",
    component: MemoriesPanel,
    render: (args) => <Stateful {...args} />,
    parameters: { layout: "padded" },
    args: {
        memories: sampleMemories,
        search: {},
        onSearchChange: fn(),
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
        await expect(canvas.queryByText("Decisions")).toBeNull()
        await expect(canvas.getByLabelText("Pinned")).toBeVisible()
        await expect(canvas.getAllByRole("button", { name: /^Actions for/ })[0]).toHaveAccessibleName(
            `Actions for ${sampleMemories[0]?.text}`,
        )
        await expect(canvas.queryByText(REPLACED_MEMORY_TEXT)).toBeNull()
    },
})

export const Empty = meta.story({
    args: { memories: [] },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("No memories yet")).toBeVisible()
        await expect(canvas.getByText("Agents record decisions here.")).toBeVisible()
    },
})

export const NoMatch = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Search memories" }), "zzz")
        await waitFor(() => expect(canvas.getByText("No memories match")).toBeVisible())
        await userEvent.click(canvas.getByRole("button", { name: "Clear filters" }))
        await expect(await canvas.findByText("Postgres is the only database.")).toBeVisible()
    },
})

export const FilterByKind = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(openFilters(canvas))
        await userEvent.click(await screen.findByRole("button", { name: /^Kind:/ }))
        await userEvent.click(await screen.findByRole("option", { name: "Risks" }))
        await expect(canvas.queryByText("Postgres is the only database.")).toBeNull()
        await expect(canvas.getByText("The card processor rate limits us at 50 requests a second.")).toBeVisible()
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
        await expect(canvas.getByText(REPLACED_MEMORY_TEXT)).toBeVisible()
        await expect(canvas.getByText("Replaced")).toBeVisible()
    },
})

export const LongText = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText(LONG_MEMORY_TEXT)).not.toHaveClass("truncate")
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

export const ThousandMemories = meta.story({
    args: { memories: manyMemories },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Memory number 1 about how the project works.")).toBeVisible()
        await expect(canvas.queryByText("Memory number 1000 about how the project works.")).toBeNull()
    },
})

export const PerfSearchThousandMemories = meta.story({
    args: { memories: manyMemories },
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const input = (await canvas.findByRole("textbox", { name: "Search memories" })) as HTMLInputElement
        const p95 = await p95ToFrameReady({ run: () => typeInto(input, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
