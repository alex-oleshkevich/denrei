import type { Part, Parts, PartValue } from "../design-types"

export type PartNode = {
    id: string
    type: string
    slot?: string
    props?: Record<string, PartValue>
    opens_id?: string
    children?: readonly PartNode[]
}

/** Writes a screen as a tree, the way it reads, and gives it the shape it is stored in. */
export function partsOf(nodes: readonly PartNode[], parent: string | null = null): Parts {
    return Object.fromEntries(
        nodes.flatMap(
            ({ id, type, slot = "children", props = {}, opens_id, children = [] }, order): [string, Part][] => [
                [id, { type, place: { parent, slot, order }, props, opens_id }],
                ...Object.entries(partsOf(children, id)),
            ],
        ),
    )
}

export const appBar = (title: string, actions: readonly PartNode[] = []): PartNode => ({
    id: "bar",
    type: "AppBar",
    props: { title },
    children: [
        { id: "back", type: "IconButton", slot: "leading", props: { icon: "chevron-left", label: "Back" } },
        ...actions,
    ],
})

const body = (children: readonly PartNode[]): PartNode => ({
    id: "body",
    type: "Stack",
    props: { gap: "4", padding: "4" },
    children,
})

const row = (id: string, title: string, description: string): PartNode => ({
    id,
    type: "Row",
    props: { title, description, detail: "", icon: "" },
})

const field = (id: string, label: string, control: string): PartNode => ({
    id,
    type: "FormField",
    props: { label },
    children: [{ id: `${id}-control`, type: control, props: { placeholder: "" } }],
})

const settingsRow = (id: string, title: string, description: string, checked: boolean): PartNode => ({
    id,
    type: "SettingsRow",
    props: { title, description },
    children: [{ id: `${id}-switch`, type: "Switch", slot: "control", props: { label: title, checked } }],
})

const items = [
    row("row-1", "First item", "What it is about"),
    row("row-2", "Second item", "What it is about"),
    row("row-3", "Third item", "What it is about"),
]

export type MockupTemplate = "blank" | "list" | "detail" | "form" | "empty" | "banner" | "settings"

/** What a new screen starts with. */
export const MOCKUP_TEMPLATES: readonly { value: MockupTemplate; label: string; nodes: readonly PartNode[] }[] = [
    { value: "blank", label: "Empty screen", nodes: [] },
    {
        value: "list",
        label: "List screen",
        nodes: [appBar("Items"), { id: "list", type: "List", children: items }],
    },
    {
        value: "detail",
        label: "Detail screen",
        nodes: [
            appBar("Item"),
            body([
                { id: "title", type: "Heading", props: { text: "First item", level: "title" } },
                { id: "summary", type: "Text", props: { text: "One or two sentences about it." } },
                { id: "state", type: "Property", props: { label: "Status", value: "In progress", icon: "clock" } },
                { id: "owner", type: "Property", props: { label: "Owner", value: "Mira Patel", icon: "user" } },
                { id: "action", type: "Button", props: { text: "Mark as done" } },
            ]),
        ],
    },
    {
        value: "form",
        label: "Form",
        nodes: [
            appBar("New item"),
            body([
                field("name", "Name", "Input"),
                field("notes", "Notes", "Textarea"),
                { id: "save", type: "Button", props: { text: "Save" } },
            ]),
        ],
    },
    {
        value: "empty",
        label: "Empty state",
        nodes: [
            appBar("Items"),
            {
                id: "nothing",
                type: "EmptyState",
                props: { title: "No items yet", description: "New items show here.", icon: "inbox" },
                children: [{ id: "add", type: "Button", slot: "action", props: { text: "Add an item" } }],
            },
        ],
    },
    {
        value: "banner",
        label: "Banner",
        nodes: [
            appBar("Items"),
            { id: "banner", type: "Banner", props: { text: "Say what happened and what to do.", icon: "info" } },
            { id: "list", type: "List", children: items },
        ],
    },
    {
        value: "settings",
        label: "Settings screen",
        nodes: [
            appBar("Settings"),
            body([
                {
                    id: "general",
                    type: "Section",
                    props: { title: "General", description: "" },
                    children: [
                        settingsRow("first", "First setting", "What changes when it is on.", true),
                        settingsRow("second", "Second setting", "What changes when it is on.", false),
                    ],
                },
            ]),
        ],
    },
]
