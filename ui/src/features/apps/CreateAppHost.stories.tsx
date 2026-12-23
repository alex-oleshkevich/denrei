import { QueryClientProvider } from "@tanstack/react-query"
import { closeOverlay, openOverlay } from "@/commands"
import { queryClient } from "@/lib/query-client"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { CreateAppHost } from "./CreateAppHost"

const meta = preview.meta({
    title: "Blocks/Apps/Create app host",
    component: CreateAppHost,
    args: { workspace: "acme", projects: sampleProjects, routeProjectKey: "MOB" },
    decorators: [
        (Story) => (
            <QueryClientProvider client={queryClient}>
                <Story />
            </QueryClientProvider>
        ),
    ],
    beforeEach() {
        queryClient.clear()
        openOverlay("createApp")
        return () => closeOverlay()
    },
})

export const RouteProjectFirst = meta.story({})

export const OutsideAProject = meta.story({ args: { routeProjectKey: undefined } })

export const LongProjectName = meta.story({
    args: {
        routeProjectKey: "MOB",
        projects: sampleProjects.map((project) => ({
            ...project,
            name: `${project.name} for enterprise accounts with single sign-on, audit exports and billing pages`,
        })),
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
