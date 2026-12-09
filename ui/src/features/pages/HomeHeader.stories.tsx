import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { HomeHeader } from "./HomeHeader"

const meta = preview.meta({
    title: "Blocks/Pages/HomeHeader",
    component: HomeHeader,
    args: { home: "Wiki", workspace: "acme", onNewPage: fn() },
    decorators: [
        (Story) => (
            <div className="@container/panel w-full">
                <Story />
            </div>
        ),
    ],
})

export const Wiki = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("link", { name: "All pages" })).toHaveAttribute("href", "/acme/wiki/all")
    },
})

export const Project = meta.story({
    args: { home: "Mobile app", projectKey: "MOB" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("link", { name: "All pages" })).toHaveAttribute(
            "href",
            "/acme/projects/MOB/pages/all",
        )
    },
})

export const NewPage = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "New page" }))
        await expect(args.onNewPage).toHaveBeenCalledTimes(1)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
