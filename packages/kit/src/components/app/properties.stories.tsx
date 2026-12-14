import { Bug, Check, Circle, CircleDot, Flag, X } from "lucide-react"
import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { List } from "./list"
import { Person } from "./people"
import { ItemRow, PropGroup, PropRow } from "./properties"

const meta = preview.meta({
    title: "Components/Property rows",
    tags: ["autodocs"],
    component: PropGroup,
    args: { title: "Properties", children: null },
    render: (args) => (
        <div className="w-64 p-2">
            <PropGroup {...args}>
                <PropRow icon={<CircleDot />}>In Progress</PropRow>
                <PropRow icon={<Flag />}>High</PropRow>
                <PropRow icon={<Bug />}>Bug</PropRow>
                <PropRow icon={<Person person={{ name: "Ada Lovelace", hue: "indigo" }} size={16} />}>
                    Ada Lovelace
                </PropRow>
            </PropGroup>
        </div>
    ),
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("heading", { name: "Properties" })).toBeVisible()
        await expect(canvas.getByRole("button", { name: /High/ })).toBeVisible()
    },
})

export const LongValue = meta.story({
    render: () => (
        <div className="w-64 p-2">
            <PropGroup title="Properties">
                <PropRow icon={<Person person={{ name: "Max", hue: "indigo" }} size={16} />}>
                    Maximilian Alexander Featherstonehaugh-Cholmondeley the Third
                </PropRow>
            </PropGroup>
        </div>
    ),
})

export const Dark = meta.story({ ...Default.input, globals: { theme: "dark" } })

const onIndicatorClick = fn()

const itemRows = (
    <div className="w-72 p-2">
        <List aria-label="Items">
            <ItemRow
                tabIndex={0}
                indicator={<Circle className="size-3.5 text-fg-tertiary" strokeWidth={1.75} />}
                indicatorLabel="Mark done"
                onIndicatorClick={onIndicatorClick}
                text="Write the migration"
                meta="Open"
            />
            <ItemRow
                tabIndex={0}
                indicator={<Check className="size-4 text-success" strokeWidth={2.5} />}
                indicatorLabel="Mark open"
                onIndicatorClick={onIndicatorClick}
                text="Review the schema"
                meta="Done"
                muted
            />
            <ItemRow
                tabIndex={0}
                indicator={<X className="size-4 text-error" />}
                indicatorLabel="Mark done"
                onIndicatorClick={onIndicatorClick}
                text="Run the load test"
                meta="Failed"
            />
        </List>
    </div>
)

export const ItemRows = meta.story({
    beforeEach: () => onIndicatorClick.mockClear(),
    render: () => itemRows,
    play: async ({ canvas, userEvent }) => {
        const rows = canvas.getAllByRole("button", { name: /Mark/ })
        await expect(rows).toHaveLength(3)
        await userEvent.click(rows[0] as HTMLElement)
        await expect(onIndicatorClick).toHaveBeenCalledTimes(1)

        const list = canvas.getByRole("group", { name: "Items" })
        const [first, second] = list.querySelectorAll<HTMLElement>("[data-list-row]")
        first?.focus()
        await userEvent.keyboard("{ArrowDown}")
        await expect(second).toHaveFocus()
    },
})

export const ItemRowLongText = meta.story({
    render: () => (
        <div className="w-72 p-2">
            <List aria-label="Items">
                <ItemRow
                    tabIndex={0}
                    indicator={<Circle className="size-3.5 text-fg-tertiary" strokeWidth={1.75} />}
                    indicatorLabel="Mark done"
                    onIndicatorClick={onIndicatorClick}
                    text={"Deprovisioned users lose every session within sixty seconds, including ones on other devices. ".repeat(
                        5,
                    )}
                    meta="Open"
                />
            </List>
        </div>
    ),
    play: async ({ canvas }) => {
        const row = canvas.getByRole("group", { name: "Items" }).querySelector<HTMLElement>("[data-list-row]")
        await expect(row?.scrollWidth).toBeLessThanOrEqual(row?.clientWidth ?? 0)
        await expect(row?.clientHeight).toBeGreaterThan(60)
    },
})

export const ItemRowsDark = meta.story({ ...ItemRows.input, globals: { theme: "dark" } })
