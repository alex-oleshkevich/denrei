import { expect, test, vi } from "vitest"
import { navigationCommands } from "./navigation"
import type { CommandEnv, CommandRunContext } from "./registry"

const WORKSPACE_ROUTES = [
    ["go-home", "/$workspace"],
    ["go-inbox", "/$workspace/inbox"],
    ["go-sessions", "/$workspace/sessions"],
    ["go-wiki", "/$workspace/wiki"],
    ["go-connect", "/$workspace/connect"],
    ["go-settings", "/$workspace/settings/workspace"],
    ["go-members", "/$workspace/settings/members"],
] as const

const PROJECT_SECTIONS = [
    ["go-project-issues", "issues"],
    ["go-project-epics", "epics"],
    ["go-project-pages", "pages"],
    ["go-project-sessions", "sessions"],
] as const

function runNavigation(id: string, env: Partial<CommandEnv>) {
    const command = navigationCommands.find((candidate) => candidate.id === id)
    if (!command) throw new Error(`no command ${id}`)
    const navigate = vi.fn()
    const ctx = { navigate, toggleTheme: vi.fn(), ...env } as unknown as CommandRunContext
    if (command.when?.(ctx) ?? true) command.run(ctx as Parameters<typeof command.run>[0])
    return navigate
}

// GIVEN a workspace
// WHEN a Go to command runs
// THEN navigate gets its route and the workspace param
test.each(WORKSPACE_ROUTES)("%s opens its screen", (id, to) => {
    expect(runNavigation(id, { workspace: "acme" })).toHaveBeenCalledWith({ to, params: { workspace: "acme" } })
})

// GIVEN a workspace and the project PAY
// WHEN a project Go to command runs
// THEN navigate gets the project section route
test.each(PROJECT_SECTIONS)("%s opens the project section", (id, section) => {
    expect(runNavigation(id, { workspace: "acme", projectKey: "PAY" })).toHaveBeenCalledWith({
        to: "/$workspace/projects/$key/$section",
        params: { workspace: "acme", key: "PAY", section },
    })
})

// GIVEN a workspace with no current project
// WHEN a project Go to command runs
// THEN it is unavailable and navigate is not called
test.each(PROJECT_SECTIONS)("%s needs a current project", (id) => {
    expect(runNavigation(id, { workspace: "acme" })).not.toHaveBeenCalled()
})
