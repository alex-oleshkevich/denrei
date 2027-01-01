import { HueDot } from "@denrei/kit/components/app/pills"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { TrashRow } from "./TrashRow"
import { LONG_TITLE, trashedIssue } from "./trash-sample"

const meta = preview.meta({
    title: "Blocks/Trash/Trash row",
    component: TrashRow,
    args: {
        item: trashedIssue(1),
        getActions: () => [{ id: "issue-restore", label: "Restore", onSelect: fn() }],
    },
    decorators: [
        (Story) => (
            <div className="@container/panel max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})
export const WithoutKey = meta.story({
    args: { item: trashedIssue(2, { title: "Offline sync", code: undefined, icon: <HueDot hue="teal" /> }) },
})
export const LongTitle = meta.story({ args: { item: trashedIssue(3, { title: LONG_TITLE }) } })
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({
    args: { item: trashedIssue(3, { title: LONG_TITLE }) },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
