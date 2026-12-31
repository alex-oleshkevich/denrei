import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../../.storybook/preview"
import type { ProviderModels } from "./agents-data"
import { NewAgentDialog, type NewAgentDialogProps } from "./NewAgentDialog"

const atLimit = "A workspace has at most 50 agents."
const invalidName = "The name field is required."

const modelsFrom =
    (queryFn: () => Promise<{ id: string; name: string }[]>): ProviderModels =>
    (providerId) => ({ queryKey: ["provider-models", providerId], queryFn })

const listedModels = modelsFrom(async () => [
    { id: "gpt-5.5", name: "GPT-5.5" },
    { id: "gpt-5.5-mini", name: "GPT-5.5 mini" },
])

function NewAgentDialogDemo({ open = false, ...props }: Partial<NewAgentDialogProps>) {
    const [isOpen, setIsOpen] = useState(open)
    return (
        <>
            <Button variant="outline" onClick={() => setIsOpen(true)}>
                New agent
            </Button>
            <NewAgentDialog
                open={isOpen}
                onOpenChange={setIsOpen}
                onCreate={fn(async (_name: string) => undefined)}
                providerModels={listedModels}
                {...props}
            />
        </>
    )
}

const meta = preview.meta({
    title: "Blocks/Settings/New agent dialog",
    component: NewAgentDialogDemo,
    parameters: { layout: "centered" },
})

export const Empty = meta.story({
    args: { open: true },
})

export const Assistant = meta.story({
    args: {
        open: true,
        providers: [{ provider_id: "p", name: "Team", kind: "openai", base_url: null }],
        agent: {
            name: "Reviewer",
            settings: { provider_id: "p", model: "review", effort: "high", can_read_code: true },
        },
    },
})

export const ModelsLoading = meta.story({
    args: { ...Assistant.input.args, providerModels: modelsFrom(() => new Promise(() => undefined)) },
})

export const ModelsLoadError = meta.story({
    args: {
        ...Assistant.input.args,
        providerModels: modelsFrom(() => Promise.reject(new ApiError(502, "The AI provider is unavailable."))),
    },
})

export const KeysRightAfterOpen = meta.story({})

export const ReopenAfterEscape = meta.story({
    args: {
        onCreate: () => Promise.reject(new ApiError(422, "The given data was invalid.", { name: atLimit })),
    },
})

export const EmptySubmit = meta.story({
    args: {
        open: true,
        onCreate: () => Promise.reject(new ApiError(422, "The given data was invalid.", { name: invalidName })),
    },
})

export const Creates = meta.story({
    args: { open: true, onCreate: fn(async (_name: string) => undefined) },
})

export const InvalidName = meta.story({
    args: {
        open: true,
        onCreate: () => Promise.reject(new ApiError(422, "The given data was invalid.", { name: invalidName })),
    },
})

export const AtLimit = meta.story({
    args: {
        open: true,
        onCreate: () => Promise.reject(new ApiError(422, "The given data was invalid.", { name: atLimit })),
    },
})

export const Saving = meta.story({
    args: { open: true, onCreate: () => new Promise(() => undefined) },
})

export const Dark = meta.story({ args: { open: true }, globals: { theme: "dark" } })

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})

export const PerfType = meta.story({
    tags: ["perf", "!dev"],
    args: { open: true },
})
