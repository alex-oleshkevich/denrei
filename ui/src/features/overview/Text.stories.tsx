import { sampleRenderLink } from "@/test/overview-samples"
import preview from "../../../.storybook/preview"
import { BlockText } from "./overview-blocks"

const meta = preview.meta({
    title: "Blocks/Overview/Text",
    component: BlockText,
    args: {
        block: {
            type: "text",
            text: "The [installable app](epic:01900000-0000-7000-8000-00000000e001) is finished and tested, so it waits only for [your review](issue:MOB-44).",
        },
        renderLink: sampleRenderLink,
    },
})

export const Default = meta.story({})

export const NoLinks = meta.story({ args: { block: { type: "text", text: "Nothing else is planned yet." } } })

export const LongText = meta.story({
    args: {
        block: {
            type: "text",
            text: "Apple approved [version 3.2](release:01900000-0000-7000-8000-00000000d001), so the app can ship on January 8 as planned. Guest checkout has stopped until you answer one question about saved cards, and the [new order screen](epic:01900000-0000-7000-8000-00000000e002) waits for the last round of tests, which should finish tonight if nothing else breaks before then.\n\nA second paragraph keeps its own line.",
        },
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
