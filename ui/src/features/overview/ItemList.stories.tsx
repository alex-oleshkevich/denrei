import preview from "../../../.storybook/preview"
import { ItemList } from "./overview-blocks"

// biome-ignore lint/a11y/useAnchorContent: the row renders the text inside the link
const link = <a href="#issue" />

const meta = preview.meta({
    title: "Blocks/Overview/List",
    component: ItemList,
    args: {
        heading: "Now",
        items: [
            { text: "Receipts by email", link },
            { text: "Guest invites", link },
            { text: "Faster checkout on slow phones" },
        ],
    },
})

export const Default = meta.story({})

export const LongText = meta.story({
    args: {
        heading: "Done",
        items: [{ text: "Refunds in part from the order page, with a note that tells the customer why", link }],
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
