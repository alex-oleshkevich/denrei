import preview from "../../../.storybook/preview"
import { ProjectList } from "./overview-blocks"

const meta = preview.meta({
    title: "Blocks/Overview/Projects",
    component: ProjectList,
    args: {
        workspace: "acme",
        projects: [
            { key: "MOB", name: "Mobile app", title: "Checkout is almost ready for the January release." },
            { key: "PAY", name: "Payments", title: "Refunds in part wait for your review." },
        ],
    },
})

export const Default = meta.story({})

export const LongText = meta.story({
    args: {
        projects: [
            {
                key: "WEB",
                name: "Customer website and the shop for wholesale buyers",
                title: "The new product pages are live, and the wholesale shop opens after the spring release.",
            },
        ],
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
