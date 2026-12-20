import preview from "../../../.storybook/preview"
import { List, ListRow } from "./list"
import { SettingsBox, SettingsRow } from "./settings/layout"
import { VirtualList } from "./virtual-list"

const ROW_PX = 40
const SETTINGS_ROW_PX = 56
const LONG_ROW_COUNT = 10_000

const rows = (count: number) => Array.from({ length: count }, (_, index) => `Row ${index + 1}`)

const meta = preview.meta({
    title: "Components/Virtual list",
    tags: ["autodocs"],
    component: VirtualList<string>,
    decorators: [
        (Story) => (
            <div className="h-80 overflow-auto">
                <Story />
            </div>
        ),
    ],
    args: {
        items: rows(5),
        estimateSize: ROW_PX,
        getKey: (row) => row,
        renderItem: (row) => <ListRow>{row}</ListRow>,
        render: <List aria-label="Rows" />,
    },
})

export const Short = meta.story({})

export const Long = meta.story({
    args: { items: rows(LONG_ROW_COUNT) },
})

export const Empty = meta.story({
    args: { items: [] },
})

export const VariableHeights = meta.story({
    args: {
        items: rows(200),
        renderItem: (row) => (
            <ListRow className="h-auto py-3">
                {row.endsWith("0") ? `${row}: a longer row that wraps onto more lines. `.repeat(4) : row}
            </ListRow>
        ),
    },
})

export const InSettingsBox = meta.story({
    args: {
        items: rows(500),
        estimateSize: SETTINGS_ROW_PX,
        render: <SettingsBox />,
        renderItem: (row) => <SettingsRow title={row} description="A settings row in a virtual list." />,
    },
})
