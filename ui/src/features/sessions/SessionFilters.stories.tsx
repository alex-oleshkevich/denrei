import { useState } from "react"
import { expect, fn, screen } from "storybook/test"
import { sampleSessionSummaries } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionFilters, type SessionFiltersProps } from "./SessionFilters"
import type { SessionsSearch } from "./sessions-search"

function Stateful({ search: initial, onSearchChange, sessions }: SessionFiltersProps) {
    const [search, setSearch] = useState<SessionsSearch>(initial)
    return (
        <SessionFilters
            sessions={sessions}
            search={search}
            onSearchChange={(next) => {
                setSearch(next)
                onSearchChange(next)
            }}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Sessions/SessionFilters",
    component: SessionFilters,
    render: (args) => <Stateful {...args} />,
    args: { sessions: sampleSessionSummaries, search: {}, onSearchChange: fn() },
})

export const Closed = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Filters" })).toBeVisible()
    },
})

export const Open = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: /^Status:/ })).toHaveTextContent("Open")
        await expect(screen.getByRole("button", { name: /^Project:/ })).toHaveTextContent("All")
        await expect(screen.getByRole("button", { name: /^Agent:/ })).toHaveTextContent("All")
        await expect(screen.getByRole("button", { name: /^Started by:/ })).toHaveTextContent("All")
    },
})

export const Applied = meta.story({
    args: { search: { status: "asking", project: "MOB" } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Filters" }))
        await expect(await screen.findByRole("button", { name: /^Status:/ })).toHaveTextContent("Asking")
        await expect(screen.getByRole("button", { name: /^Project:/ })).toHaveTextContent("MOB")
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
