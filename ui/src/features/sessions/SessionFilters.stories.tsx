import { useState } from "react"
import { fn } from "storybook/test"
import { sampleProjects } from "@/test/sample-data"
import { sampleSessionSummaries } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionFilters, type SessionFiltersProps } from "./SessionFilters"
import type { SessionsSearch } from "./sessions-search"

function Stateful({ search: initial, onSearchChange, sessions, projects }: SessionFiltersProps) {
    const [search, setSearch] = useState<SessionsSearch>(initial)
    return (
        <SessionFilters
            sessions={sessions}
            projects={projects}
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
    args: { sessions: sampleSessionSummaries, projects: sampleProjects, search: {}, onSearchChange: fn() },
})

export const Closed = meta.story({})

export const Open = meta.story({})

export const Applied = meta.story({
    args: { search: { status: "asking", project: "MOB" } },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
