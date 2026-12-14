import { expect, screen, waitFor } from "storybook/test"
import { closeOverlay, openOverlay } from "@/commands"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { CreateEpicHost } from "./CreateEpicHost"

const meta = preview.meta({
    title: "Blocks/Epics/Create epic host",
    component: CreateEpicHost,
    args: { workspace: "acme", projects: sampleProjects },
    beforeEach: () => () => closeOverlay(),
})

const dialog = () => screen.findByRole("dialog", { name: "New epic" })

// GIVEN the route project is Mobile app WHEN the New epic request arrives THEN the dialog shows that project
export const RouteProjectFirst = meta.story({
    args: { routeProjectKey: "MOB" },
    play: async () => {
        openOverlay("createEpic")
        await expect(await dialog()).toHaveTextContent("Mobile app")
    },
})

// GIVEN the open dialog WHEN another project is chosen in the chip THEN the chip names it
export const SwitchProject = meta.story({
    args: { routeProjectKey: "MOB" },
    play: async ({ userEvent }) => {
        openOverlay("createEpic")
        await userEvent.click(await screen.findByRole("button", { name: "Mobile app" }))
        await userEvent.click(await screen.findByRole("option", { name: /Payments/ }))
        await waitFor(() => expect(screen.getByRole("button", { name: "Payments" })).toBeVisible())
    },
})
