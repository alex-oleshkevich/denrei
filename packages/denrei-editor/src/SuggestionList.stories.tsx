import { fn } from "storybook/test"
import preview from "../.storybook/preview"
import { SuggestionList } from "./SuggestionList"
import { slashItems } from "./slash-items"

const meta = preview.meta({
    component: SuggestionList,
    title: "Components/Suggestion list",
    tags: ["autodocs"],
    args: {
        label: "Insert block",
        empty: "No matches",
        items: slashItems(""),
        active: "h1",
        onActiveChange: fn(),
        onActiveOption: fn(),
        onPick: fn(),
    },
})

export const Default = meta.story({})

export const Filtered = meta.story({
    args: { items: slashItems("head"), active: "h2" },
})

export const Empty = meta.story({
    args: { items: [], active: "" },
})

export const LongLabel = meta.story({
    args: {
        items: [
            {
                id: "long",
                label: "Insert the release checklist template with every rollout step",
                group: "Templates for the infrastructure and developer experience team",
                hint: "checklist-template",
            },
        ],
        active: "long",
    },
})
