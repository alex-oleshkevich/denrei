import { Bug, Check, Circle, CircleDot, Flag, X } from "lucide-react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { List } from "./list"
import { Person } from "./people"
import { ItemRow, LoadedPropGroup, PropGroup, PropRow, PropStrip } from "./properties"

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

export const Default = meta.story({})

export const LoadedRows = meta.story({
    render: () => (
        <div className="flex w-64 flex-col gap-4 p-2">
            <LoadedPropGroup title="Attachments" isLoading={false} hasError={false} onRetry={fn()}>
                {[<ItemRow key="notes" indicator={<Circle className="size-4" />} text="Meeting notes" />]}
            </LoadedPropGroup>
            <LoadedPropGroup title="Attachments" isLoading hasError={false} onRetry={fn()}>
                {[]}
            </LoadedPropGroup>
            <LoadedPropGroup title="Attachments" isLoading={false} hasError onRetry={fn()}>
                {[]}
            </LoadedPropGroup>
        </div>
    ),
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

export const Strip = meta.story({
    render: () => (
        <div className="w-80 p-2">
            <PropStrip>
                <PropGroup title="Properties">
                    <PropRow icon={<CircleDot />}>In Progress</PropRow>
                    <PropRow icon={<Flag />}>High</PropRow>
                    <PropRow icon={<Bug />}>Bug</PropRow>
                    <PropRow icon={<Person person={{ name: "Ada Lovelace", hue: "indigo" }} size={16} />}>
                        Ada Lovelace
                    </PropRow>
                </PropGroup>
                <PropGroup title="Location">
                    <PropRow icon={<Circle />}>A long value that has to truncate inside its chip</PropRow>
                </PropGroup>
            </PropStrip>
        </div>
    ),
})

export const StripDark = meta.story({ ...Strip.input, globals: { theme: "dark" } })

const allProperties = (
    <>
        <PropGroup title="Properties">
            <PropRow label="Status" icon={<CircleDot />}>
                In Progress
            </PropRow>
            <PropRow label="Priority" icon={<Flag />}>
                High
            </PropRow>
            <PropRow label="Type" icon={<Bug />}>
                Bug
            </PropRow>
            <PropRow label="Delegate" icon={<Person size={16} />} />
            <PropRow label="Assignee" icon={<Person person={{ name: "Ada Lovelace", hue: "indigo" }} size={16} />}>
                Ada Lovelace
            </PropRow>
        </PropGroup>
        <PropGroup title="Epic">
            <PropRow label="Epic" icon={<Circle />} emptyText="No epic" />
        </PropGroup>
    </>
)

export const StripWithMore = meta.story({
    render: () => (
        <div className="w-80 p-2">
            <PropStrip more={allProperties}>
                <PropRow label="Status" icon={<CircleDot />}>
                    In Progress
                </PropRow>
                <PropRow label="Priority" icon={<Flag />}>
                    High
                </PropRow>
                <PropRow label="Type" icon={<Bug />}>
                    Bug
                </PropRow>
                <PropRow label="Delegate" icon={<Person size={16} />} />
            </PropStrip>
        </div>
    ),
})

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
})

export const ItemRowTrailing = meta.story({
    render: () => (
        <div className="w-72 p-2">
            <List aria-label="Items">
                <ItemRow
                    tabIndex={0}
                    indicator={<Circle className="size-3.5 text-fg-tertiary" strokeWidth={1.75} />}
                    text="Write the migration"
                    trailing="Always visible"
                    meta="On hover"
                />
                <ItemRow
                    tabIndex={0}
                    indicator={<Circle className="size-3.5 text-fg-tertiary" strokeWidth={1.75} />}
                    text="Review the schema and the indexes with the team"
                    trailing="Always visible"
                />
            </List>
        </div>
    ),
})

export const ItemRowsDark = meta.story({ ...ItemRows.input, globals: { theme: "dark" } })
