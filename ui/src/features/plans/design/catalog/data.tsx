import { hueFor } from "@denrei/kit/components/app/initial-mark"
import { GroupBand, ListRow } from "@denrei/kit/components/app/list"
import { Person } from "@denrei/kit/components/app/people"
import { LabelPill, Pill } from "@denrei/kit/components/app/pills"
import { SettingsBox, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Kbd } from "@denrei/kit/components/ui/kbd"
import { Badge, CircleUser, Keyboard, List, ListTree, Rows2, Settings2, Table2, Tag, TextQuote } from "lucide-react"
import { choice, column, defineEntry, flag, icon, list, marked, row, text } from "./catalog-types"
import { NamedIcon } from "./icons"

const AVATAR_SIZES = { sm: 20, default: 24, lg: 40 } as const
const cellsOf = (line: string) => line.split("|").map((cell) => cell.trim())

export const dataEntries = [
    defineEntry({
        type: "List",
        label: "List",
        group: "Data",
        icon: List,
        keywords: "rows items collection",
        width: "fill",
        options: {},
        slots: [marked(column("children", "Rows"))],
        example: [
            { type: "Row", props: { icon: "clock", title: "Photo of parcel 4821", detail: "2 min" } },
            { type: "Row", props: { icon: "clock", title: "Signature, 12 Mill Lane", detail: "9 min" } },
            { type: "Row", props: { icon: "warning", title: "Address changed", detail: "1 h" } },
        ],
        render: ({ slots, root }) => (
            <div {...root} className="flex min-w-0 flex-col">
                {slots.children}
            </div>
        ),
    }),
    defineEntry({
        type: "Row",
        label: "Row",
        group: "Data",
        icon: Rows2,
        keywords: "list item line",
        width: "fill",
        options: {
            title: text("Title", "Photo of parcel 4821"),
            description: text("Description", ""),
            detail: text("Detail", "2 min"),
            icon: icon("Icon", "clock"),
            selected: flag("Selected"),
        },
        slots: [row("trailing", "Right")],
        render: ({ values, slots, root }) => (
            <ListRow {...root} selected={values.selected} className="h-auto min-h-row py-1.5">
                <NamedIcon name={values.icon} className="size-4 shrink-0 text-fg-tertiary" />
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-fg-primary">{values.title}</span>
                    {values.description && (
                        <span className="truncate text-fg-tertiary text-meta">{values.description}</span>
                    )}
                </span>
                {values.detail && <span className="shrink-0 text-fg-tertiary text-meta">{values.detail}</span>}
                {slots.trailing && <span className="flex shrink-0 items-center gap-1.5">{slots.trailing}</span>}
            </ListRow>
        ),
    }),
    defineEntry({
        type: "GroupBand",
        label: "Group heading",
        group: "Data",
        icon: ListTree,
        keywords: "list section band",
        width: "fill",
        options: { label: text("Text", "Waiting to send"), icon: icon("Icon") },
        render: ({ values, root }) => (
            <GroupBand
                {...root}
                label={values.label}
                icon={<NamedIcon name={values.icon} className="size-4 text-fg-tertiary" />}
                className="static"
            />
        ),
    }),
    defineEntry({
        type: "SettingsRow",
        label: "Settings row",
        group: "Data",
        icon: Settings2,
        keywords: "preference option",
        width: "fill",
        options: {
            title: text("Title", "Send over mobile data"),
            description: text("Description", "Photos wait for Wi-Fi when this is off."),
            icon: icon("Icon"),
        },
        slots: [row("control", "Control")],
        example: [{ type: "Switch", slot: "control" }],
        render: ({ values, slots, root }) => (
            <SettingsBox {...root}>
                <SettingsRow
                    title={values.title}
                    description={values.description}
                    icon={values.icon ? <NamedIcon name={values.icon} /> : undefined}
                    control={slots.control}
                />
            </SettingsBox>
        ),
    }),
    defineEntry({
        type: "Property",
        label: "Property",
        group: "Data",
        icon: TextQuote,
        keywords: "detail key value field",
        width: "fill",
        options: { label: text("Name", "Courier"), value: text("Value", "Mira Patel"), icon: icon("Icon", "user") },
        render: ({ values, root }) => (
            <div {...root} className="flex min-h-prop min-w-0 items-center gap-2.5 text-ui">
                <NamedIcon name={values.icon} className="size-3.5 shrink-0 text-fg-tertiary" />
                <span className="w-24 shrink-0 truncate text-fg-tertiary">{values.label}</span>
                <span className="min-w-0 flex-1 truncate text-fg-primary">{values.value}</span>
            </div>
        ),
    }),
    defineEntry({
        type: "Table",
        label: "Table",
        group: "Data",
        icon: Table2,
        keywords: "grid columns rows",
        width: "fill",
        options: {
            columns: list("Columns", ["Courier", "Waiting", "Last seen"], "One column on each line"),
            rows: list(
                "Rows",
                [
                    "Mira Patel | 4 actions | 2 min ago",
                    "Jonas Weber | 1 action | 14 min ago",
                    "Ada Okafor | None | Now",
                ],
                "One row on each line, cells split by |",
            ),
        },
        render: ({ values, root }) => (
            <table {...root} className="w-full table-fixed border-collapse text-left text-ui">
                <thead>
                    <tr className="h-band border-line-secondary border-b text-fg-tertiary text-meta">
                        {values.columns.map((name, index) => (
                            // biome-ignore lint/suspicious/noArrayIndexKey: two columns can have the same name
                            <th key={index} className="truncate px-3 font-normal">
                                {name}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {values.rows.map((line, index) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: two rows can say the same
                        <tr key={index} className="h-row border-line-secondary/60 border-b text-fg-secondary">
                            {cellsOf(line)
                                .slice(0, values.columns.length)
                                .map((cell, cellIndex) => (
                                    // biome-ignore lint/suspicious/noArrayIndexKey: two cells can say the same
                                    <td key={cellIndex} className="truncate px-3 first:text-fg-primary">
                                        {cell}
                                    </td>
                                ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        ),
    }),
    defineEntry({
        type: "Avatar",
        label: "Avatar",
        group: "Data",
        icon: CircleUser,
        keywords: "person user agent photo",
        width: "fit",
        options: {
            name: text("Name", "Mira Patel"),
            size: choice("Size", ["sm", "default", "lg"], "default", { sm: "Small", default: "Normal", lg: "Large" }),
            agent: flag("Agent"),
        },
        render: ({ values, root }) => (
            <span {...root} className="inline-flex shrink-0">
                <Person
                    person={{ name: values.name, hue: hueFor(values.name), agent: values.agent }}
                    size={AVATAR_SIZES[values.size]}
                />
            </span>
        ),
    }),
    defineEntry({
        type: "Pill",
        label: "Pill",
        group: "Data",
        icon: Badge,
        keywords: "badge status tag",
        width: "fit",
        options: {
            text: text("Text", "Waiting"),
            tone: choice("Tone", ["neutral", "brand", "danger"], "neutral", {
                neutral: "Normal",
                brand: "Accent",
                danger: "Error",
            }),
            dot: flag("Dot", true),
            icon: icon("Icon"),
        },
        render: ({ values, root }) => (
            <Pill
                {...root}
                tone={values.tone}
                dot={values.dot}
                icon={values.icon ? <NamedIcon name={values.icon} /> : undefined}
            >
                {values.text}
            </Pill>
        ),
    }),
    defineEntry({
        type: "Label",
        label: "Label",
        group: "Data",
        icon: Tag,
        keywords: "tag category color",
        width: "fit",
        options: { name: text("Text", "Fragile") },
        render: ({ values, root }) => (
            <span {...root} className="inline-flex min-w-0">
                <LabelPill name={values.name} hue={hueFor(values.name)} />
            </span>
        ),
    }),
    defineEntry({
        type: "Kbd",
        label: "Key",
        group: "Data",
        icon: Keyboard,
        keywords: "shortcut hotkey keyboard",
        width: "fit",
        options: { text: text("Key", "K") },
        render: ({ values, root }) => <Kbd {...root}>{values.text}</Kbd>,
    }),
]
