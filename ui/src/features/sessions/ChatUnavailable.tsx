import { BlockState } from "@denrei/kit/components/app/block-state"
import { Button } from "@denrei/kit/components/ui/button"
import { Plus } from "lucide-react"

export type ChatUnavailableProps = {
    isLoading: boolean
    notFound: boolean
    error: string | undefined
    retry: () => void
    onNewChat: () => void
}

/** Stands in for a chat beside a screen while its session loads, failed to load or is deleted. */
export function ChatUnavailable({ isLoading, notFound, error, retry, onNewChat }: ChatUnavailableProps) {
    if (notFound)
        return (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
                <p className="text-fg-tertiary text-ui">This chat was deleted.</p>
                <Button variant="outline" onClick={onNewChat}>
                    <Plus /> New chat
                </Button>
            </div>
        )

    return (
        <BlockState
            isLoading={isLoading}
            loadingLabel="Loading chat"
            error={error}
            errorTitle="Could not load the chat"
            onRetry={retry}
        />
    )
}
