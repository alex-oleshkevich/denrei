import { HttpResponse, http } from "msw"
import { expect, screen, waitFor } from "storybook/test"
import { closeOverlay, openOverlay } from "@/commands"
import { Route as HomeRoute } from "@/routes/$workspace/index"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { GoToPageHost } from "./GoToPageHost"
import { samplePage, samplePages } from "./pages-sample"

const searchFor = (pages = samplePages) => http.get("/api/workspaces/acme/pages/search", () => HttpResponse.json(pages))

const meta = preview.meta({
    component: GoToPageHost,
    title: "Blocks/Pages/Go to page host",
    args: { workspace: "acme" },
    parameters: screenParameters,
    render: () => <AppAt to={HomeRoute.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach: ({ msw }) => {
        msw.use(searchFor())
        return closeOverlay
    },
})

export const Results = meta.story({
    play: async (context) => {
        await settled(context)
        openOverlay("goToPage")
        await expect(await screen.findByRole("option", { name: /Release checklist/ })).toBeVisible()
    },
})

export const NoMatch = meta.story({
    beforeEach: ({ msw }) => msw.use(searchFor([])),
    play: async (context) => {
        await settled(context)
        openOverlay("goToPage")
        const empty = await screen.findByText("No pages found")
        await waitFor(() => expect(empty).toBeVisible())
    },
})

export const NavigatesOnSelect = meta.story({
    beforeEach: ({ msw }) => msw.use(searchFor([samplePage(1, { title: "Release checklist", icon: "📦" })])),
    play: async (context) => {
        await settled(context)
        openOverlay("goToPage")
        await context.userEvent.click(await screen.findByRole("option", { name: /Release checklist/ }))
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    },
})
