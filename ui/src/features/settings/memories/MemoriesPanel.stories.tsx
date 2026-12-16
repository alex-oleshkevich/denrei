import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { MemoriesPanel, type MemoriesPanelProps } from "./MemoriesPanel"
import { manyMemories, sampleMemories } from "./memories-sample"
import type { MemorySearch } from "./memory-search"

function Stateful({ search: initial, ...args }: MemoriesPanelProps) {
    const [search, setSearch] = useState<MemorySearch>(initial)
    return <MemoriesPanel {...args} search={search} onSearchChange={setSearch} />
}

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

export const Default = meta.story({})

export const Empty = meta.story({
    args: { memories: [] },
})

export const NoMatch = meta.story({})

export const FilterByKind = meta.story({})

export const PinnedOnly = meta.story({})

export const ShowReplaced = meta.story({})

export const LongText = meta.story({})

export const Deleting = meta.story({})

export const ThousandMemories = meta.story({
    args: { memories: manyMemories },
})

export const PerfSearchThousandMemories = meta.story({
    args: { memories: manyMemories },
    tags: ["perf", "!dev"],
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
