import { closeOverlay } from "@/commands"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { CreateEpicHost } from "./CreateEpicHost"

const meta = preview.meta({
    title: "Blocks/Epics/Create epic host",
    component: CreateEpicHost,
    args: { workspace: "acme", projects: sampleProjects },
    beforeEach: () => () => closeOverlay(),
})

// GIVEN the route project is Mobile app WHEN the New epic request arrives THEN the dialog shows that project
export const RouteProjectFirst = meta.story({
    args: { routeProjectKey: "MOB" },
})

// GIVEN the open dialog WHEN another project is chosen in the chip THEN the chip names it
export const SwitchProject = meta.story({
    args: { routeProjectKey: "MOB" },
})
