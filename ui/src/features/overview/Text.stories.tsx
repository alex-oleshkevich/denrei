import preview from "../../../.storybook/preview"
import { BlockText } from "./overview-blocks"

const meta = preview.meta({
    title: "Blocks/Overview/Text",
    component: BlockText,
    args: {
        block: {
            type: "text",
            project_key: "DEN",
            text: "The [installable app](goal:installable-app) is finished and tested, so it waits only for you.",
        },
        renderLink: (_project_key: string, text: string) => (
            <button key={text} type="button" className="underline">
                {text}
            </button>
        ),
    },
})

export const Default = meta.story({})

export const NoLinks = meta.story({
    args: { block: { type: "text", project_key: "DEN", text: "Nothing else is planned yet." } },
})

export const LongText = meta.story({
    args: {
        block: {
            type: "text",
            project_key: "SHOP",
            text: "Apple approved [version 3.2](goal:shop-3-2), so Shop can ship on January 8 as planned. Guest checkout has stopped until you answer one question about saved cards, and the [new order screen](goal:order-screen) waits for the last round of tests, which should finish tonight if nothing else breaks before then.",
        },
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
