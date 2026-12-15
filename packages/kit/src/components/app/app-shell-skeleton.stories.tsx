import preview from "../../../.storybook/preview"
import { AppShellSkeleton } from "./app-shell-skeleton"

const meta = preview.meta({
    component: AppShellSkeleton,
    title: "Components/App shell skeleton",
    tags: ["autodocs"],
    parameters: { layout: "fullscreen" },
})

export const Default = meta.story({})
