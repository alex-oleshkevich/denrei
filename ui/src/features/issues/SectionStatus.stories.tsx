import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { SectionStatus } from "./SectionStatus"

const meta = preview.meta({
    title: "Blocks/Issues/Section status",
    component: SectionStatus,
    args: { label: "comments", isLoading: false, hasError: false, onRetry: fn() },
})

export const Loading = meta.story({
    args: { isLoading: true },
})

export const ErrorWithRetry = meta.story({
    args: { hasError: true },
})
