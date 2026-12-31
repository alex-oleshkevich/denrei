import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { AgentsSection } from "./AgentsSection"

const longName = "Nightly dependency upgrade runner for the staging cluster in the eu-central region with a long name"
const fleetLabels = ["arch=arm64", "arch=x86_64", "gpu=a100", "os=linux", "os=macos", "team=infra", "team=web"]
const onRemove = fn()
const onCreate = fn(async (_name: string) => undefined)

const meta = preview.meta({
    title: "Blocks/Settings/Agents",
    component: AgentsSection,
    parameters: { layout: "padded" },
    args: {
        agents: [
            {
                user_id: "a-builder",
                name: "Builder",
                labels: ["arch=arm64", "os=macos", "team=infra"],
                state: "working",
            },
            {
                user_id: "a-reviewer",
                name: "Reviewer",
                is_assistant: true,
                settings: { provider_id: "p", model: "review", effort: null, can_read_code: false },
                labels: [],
            },
            { user_id: "a-fleet", name: "Fleet", labels: fleetLabels, state: "asking" },
            { user_id: "a-long", name: longName, labels: ["os=linux"], state: "starting" },
            { user_id: "a-docs", name: "Docs", labels: ["os=linux", "team=web"], state: "disconnected" },
            { user_id: "a-idle", name: "Idle one", labels: ["os=linux"], state: "idle" },
        ],
        canManage: true,
        providers: [{ provider_id: "p", name: "Team", kind: "openai", base_url: null }],
        providerModels: (providerId) => ({
            queryKey: ["provider-models", providerId],
            queryFn: async () => [{ id: "review", name: "Review" }],
        }),
        onAddProvider: fn(),
        onEditProvider: fn(),
        onCheckProvider: fn(async () => undefined),
        onDeleteProvider: fn(),
        onEdit: fn(),
        onRemove,
        onCreate,
    },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Empty = meta.story({
    args: { agents: [] },
})

export const NewAgent = meta.story({})

export const NewAgentFromEmptyState = meta.story({
    args: { agents: [] },
})

export const Loading = meta.story({ args: { agents: [], isLoading: true } })

export const LoadError = meta.story({
    args: { agents: [], error: "Could not load agents. Try again." },
})

export const RemoveAsks = meta.story({})
