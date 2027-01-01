import { fn } from "storybook/test"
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

export const Default = meta.story({})

export const Loading = meta.story({
    args: { epics: [], isLoading: true },
})

export const Empty = meta.story({
    args: { epics: [] },
})

export const ErrorState = meta.story({
    args: { epics: [], error: "Request failed (500)" },
})

export const Many = meta.story({
    args: {
        epics: Array.from({ length: 200 }, (_, index) =>
            sampleEpic({ epic_id: `e${index}`, title: `Epic ${index + 1}`, hue: "blue" }),
        ),
    },
})

export const Narrow = meta.story({
    args: {
        epics: [
            sampleEpic({
                epic_id: "mobile-rollout",
                title: "Coordinate the mobile rollout with the support and infrastructure teams",
            }),
            ...sampleEpics.slice(1),
        ],
    },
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
})

export const DoneTab = meta.story({
    args: { search: { state: "done" } },
})

export const TabHidesAllEpics = meta.story({
    args: { search: { state: "in_progress" }, epics: sampleEpics.filter((epic) => epic.state !== "in_progress") },
})

export const NoMatchClearsFilters = meta.story({
    args: { search: { state: "planned", lead: "u1", orderBy: "name" } },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
