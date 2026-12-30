import { Plus } from "lucide-react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { GroupBand, List, ListHeader, ListRow, TwoLineRow } from "./list"
import { RowMenu } from "./row-menu"

const meta = preview.meta({
    title: "Components/List",
    tags: ["autodocs"],
    component: ListRow,
    decorators: [
        (Story) => (
            <div className="@container/panel w-full">
                <Story />
            </div>
        ),
    ],
})

const Row = ({ text }: { text: string }) => (
    <ListRow>
        <span className="min-w-0 flex-1 truncate">{text}</span>
    </ListRow>
)

export const PlainRow = meta.story({ render: () => <Row text="Any content a row needs" /> })

export const Inset = meta.story({ args: { variant: "inset", children: "Inside a document" } })

export const Focused = meta.story({
    render: () => (
        <ListRow focused="keyboard">
            <span className="min-w-0 flex-1 truncate">Keyboard cursor</span>
        </ListRow>
    ),
})

export const Selected = meta.story({
    render: () => (
        <ListRow selected>
            <span className="min-w-0 flex-1 truncate">Selected row</span>
        </ListRow>
    ),
})

export const Grouped = meta.story({
    render: () => (
        <List aria-label="Groups">
            <GroupBand
                label="In Progress"
                onToggle={fn()}
                actions={
                    <Button variant="ghost" size="icon-sm" aria-label="Add to In Progress">
                        <Plus />
                    </Button>
                }
            />
            <Row text="First row" />
            <Row text="Second row" />
            <GroupBand label="Backlog" collapsed onToggle={fn()} />
        </List>
    ),
})

export const VisibleActions = meta.story({
    render: () => (
        <GroupBand
            label="In Progress"
            actionsVisible
            actions={
                <Button variant="ghost" size="icon-sm" aria-label="Add to In Progress">
                    <Plus />
                </Button>
            }
        />
    ),
})

const headerRow = (
    <ListHeader>
        <span className="min-w-0 flex-1">Name</span>
        <span className="w-24 shrink-0">Updated</span>
    </ListHeader>
)

export const Header = meta.story({
    render: () => headerRow,
})

export const HeaderAboveRows = meta.story({
    render: () => (
        <>
            {headerRow}
            <Row text="Getting started" />
            <Row text="Release checklist" />
        </>
    ),
})

export const HeaderDark = meta.story({ ...Header.input, globals: { theme: "dark" } })

export const HeaderNarrow = meta.story({
    render: () => (
        <div className="w-[375px]">
            <div className="@container/panel">{headerRow}</div>
        </div>
    ),
})

export const GroupedMobile = meta.story({
    ...Grouped.input,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const phone = { viewport: { value: "mobile1", isRotated: false } }

const twoLineRows = (
    <List aria-label="Trips">
        <TwoLineRow
            icon={<Plus />}
            title="Book the flights and the hotel for the spring team gathering"
            meta="Travel · 3 of 8 done"
            render={<a href="#trip" />}
            trailing={
                <RowMenu
                    label="Actions for the trip"
                    getActions={() => [{ id: "open", label: "Open", onSelect: fn() }]}
                />
            }
        />
        <TwoLineRow title="Groceries" meta="Home · No items" render={<a href="#groceries" />} />
        <TwoLineRow
            title={"A title that is far too long to fit on two lines, so it clamps after the second one and shows the rest nowhere at all. ".repeat(
                2,
            )}
            meta="Updated · 12 minutes ago · a very long meta line that has to truncate on a single line"
            render={<a href="#long" />}
        />
    </List>
)

export const TwoLine = meta.story({ render: () => twoLineRows, globals: phone })

export const TwoLineDark = meta.story({ render: () => twoLineRows, globals: { ...phone, theme: "dark" } })
