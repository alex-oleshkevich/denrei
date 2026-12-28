import { closeOverlay, openOverlay } from "@/commands"
import { sampleProjects } from "@/test/sample-data"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { CreateEnvironmentHost } from "./CreateEnvironmentHost"

const meta = preview.meta({
    title: "Blocks/Environments/Create environment host",
    component: CreateEnvironmentHost,
    args: { workspace: "acme", projects: sampleProjects, routeProjectKey: "MOB" },
    render: (args) => (
        <ScreenAt path="/">
            <CreateEnvironmentHost {...args} />
        </ScreenAt>
    ),
    beforeEach: () => {
        openOverlay("createEnvironment")
        return () => closeOverlay()
    },
})

export const RouteProjectFirst = meta.story({})
export const OutsideAProject = meta.story({ args: { routeProjectKey: undefined } })
export const Dark = meta.story({ globals: { theme: "dark" } })
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
