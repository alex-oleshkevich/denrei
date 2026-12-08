import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EpicList } from "./EpicList"
import { sampleEpic, sampleEpics, samplePeople } from "./epics-sample"

const meta = preview.meta({
    title: "Blocks/Epics/Epics list",
    component: EpicList,
    args: {
        epics: sampleEpics,
        people: samplePeople,
        workspace: "acme",
        projectKey: "MOB",
        onRetry: fn(),
    },
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[640px] w-full flex-col">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        const list = await canvas.findByRole("group", { name: "Epics" })
        await expect(list.querySelectorAll("[data-list-row]")).toHaveLength(sampleEpics.length)
        await expect(canvas.getByRole("link", { name: /Offline sync/ })).toHaveAttribute(
            "href",
            "/acme/projects/MOB/epics/e1",
        )
    },
})

export const Loading = meta.story({
    args: { epics: [], isLoading: true },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("status", { name: "Loading epics" })).toBeVisible()
    },
})

export const Empty = meta.story({
    args: { epics: [] },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("No epics yet")).toBeVisible()
    },
})

export const ErrorState = meta.story({
    args: { epics: [], error: "Request failed (500)" },
    play: async ({ args, canvas, userEvent }) => {
        await expect(await canvas.findByRole("alert")).toHaveTextContent("Could not load epics")
        await userEvent.click(canvas.getByRole("button", { name: "Retry" }))
        await expect(args.onRetry).toHaveBeenCalledTimes(1)
    },
})

export const Many = meta.story({
    args: {
        epics: Array.from({ length: 200 }, (_, index) =>
            sampleEpic({ epic_id: `e${index}`, title: `Epic ${index + 1}`, hue: "blue" }),
        ),
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: /Epic 200/ })).toBeVisible()
    },
})

export const Narrow = meta.story({
    decorators: [
        (Story) => (
            <div className="@container/panel flex h-[640px] w-[375px] flex-col">
                <Story />
            </div>
        ),
    ],
})
