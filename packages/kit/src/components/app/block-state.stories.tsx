import { Inbox } from "lucide-react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { BlockState } from "./block-state"
import { EmptyState } from "./chrome"

const meta = preview.meta({
    title: "Components/Block state",
    tags: ["autodocs"],
    component: BlockState,
    args: {
        errorTitle: "Could not load the items",
        loadingLabel: "Loading the items",
        children: <p className="px-4 text-fg-primary text-ui">The items show here.</p>,
    },
})

export const Ready = meta.story({})

export const Empty = meta.story({
    args: {
        empty: (
            <EmptyState icon={<Inbox />} title="No items yet" description="Items show here once someone adds one." />
        ),
    },
})

export const Loading = meta.story({ args: { isLoading: true } })

export const ErrorState = meta.story({
    name: "Error",
    args: { error: "Request failed (500)", onRetry: fn() },
})

export const ErrorWithoutRetry = meta.story({ args: { error: "Request failed (500)" } })

export const LongContent = meta.story({
    args: {
        error: "The server took too long to answer, and the connection closed before the list arrived. Check your network, then try again in a few seconds.",
        errorTitle: "Could not load the items of this very long section name that keeps going",
        onRetry: fn(),
    },
})
