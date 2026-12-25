import { sampleOverview, sampleRenderLink } from "@/test/overview-samples"
import preview from "../../../.storybook/preview"
import { NewsList } from "./overview-blocks"

const news = sampleOverview().blocks.find((block) => block.type === "news")

const meta = preview.meta({
    title: "Blocks/Overview/News",
    component: NewsList,
    args: {
        items: news?.type === "news" ? news.items : [],
        renderLink: sampleRenderLink,
    },
})

export const Default = meta.story({})

export const LongText = meta.story({
    args: {
        heading: "What happened since yesterday in the mobile app and in payments",
        items: [
            {
                text: "The team finished the refund screen, the receipt email and the new order list, and all three now wait for the January release to go out together with the icon set.",
                at: "2026-12-24T10:00:00Z",
            },
        ],
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
