import preview from "../../../../../.storybook/preview"
import { bannerMockup, dispatcherMockup, htmlMockup } from "./mockups-sample"
import { ScreenFrame } from "./ScreenFrame"

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/Screen frame",
    component: ScreenFrame,
    args: {
        content: bannerMockup.content,
        components: [],
        device: "phone",
        title: "Offline banner",
        scale: 0.6,
        theme: "light",
    },
})

export const Phone = meta.story({})

export const Dark = meta.story({ args: { theme: "dark" } })

export const Desktop = meta.story({
    args: { content: dispatcherMockup.content, device: "desktop", title: "Dispatcher view", scale: 0.4 },
})

export const Html = meta.story({ args: { content: htmlMockup.content, title: "Route map" } })
