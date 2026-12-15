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
        search: { state: "all" },
        onSearchChange: fn(),
        onRetry: fn(),
        onCreate: fn(),
        onDelete: fn(),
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
        await expect(canvas.getByRole("button", { name: "Name" })).toBeVisible()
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
    play: async ({ args, canvas, userEvent }) => {
        await expect(await canvas.findByText("No epics yet")).toBeVisible()
        await expect(canvas.getByText("Create the first epic for this project.")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "New epic" }))
        await expect(args.onCreate).toHaveBeenCalledTimes(1)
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

export const SortedByProgress = meta.story({
    args: { search: { state: "all", orderBy: "progress" } },
    play: async ({ args, canvas, userEvent }) => {
        const links = await canvas.findAllByRole("link")
        await expect(links[0]).toHaveTextContent("Onboarding refresh")
        await expect(canvas.getByRole("button", { name: "Progress" })).toHaveAttribute("aria-pressed", "true")
        await userEvent.click(canvas.getByRole("button", { name: "Target date" }))
        await expect(args.onSearchChange).toHaveBeenCalledWith({ state: "all", orderBy: undefined })
    },
})

export const DoneTab = meta.story({
    args: { search: { state: "done" } },
    play: async ({ canvas }) => {
        await expect(await canvas.findAllByRole("link")).toHaveLength(2)
    },
})

export const TabHidesAllEpics = meta.story({
    args: { search: { state: "in_progress" }, epics: sampleEpics.filter((epic) => epic.state !== "in_progress") },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("No epics in progress")).toBeVisible()
        await expect(canvas.queryByRole("button", { name: "Clear filters" })).toBeNull()
    },
})

export const NoMatchClearsFilters = meta.story({
    args: { search: { state: "planned", lead: "u1", orderBy: "name" } },
    play: async ({ args, canvas, userEvent }) => {
        await expect(await canvas.findByText("No epics match these filters.")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Clear filters" }))
        await expect(args.onSearchChange).toHaveBeenCalledWith({ orderBy: "name", state: undefined, lead: undefined })
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
