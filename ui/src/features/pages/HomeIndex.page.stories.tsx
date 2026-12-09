import { HttpResponse, http } from "msw"
import { expect } from "storybook/test"
import { Route as WikiRoute } from "@/routes/$workspace/wiki.index"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { HomeIndex } from "./PageScreen"
import { samplePageDetail } from "./pages-sample"

const overview = samplePageDetail({ title: "Overview", icon: null, body: "", is_index: true })

const meta = preview.meta({
    title: "Pages/Pages/Wiki index",
    component: HomeIndex,
    parameters: screen,
    beforeEach: ({ msw }) => msw.use(http.get("/api/workspaces/acme/pages/index", () => HttpResponse.json(overview))),
})

export const Default = meta.story({
    render: () => <AppAt to={WikiRoute.to} params={{ workspace: "acme" }} user={sampleUser} />,
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("textbox", { name: "Page title" })).toHaveValue("Overview")
        await expect(context.canvas.getByRole("button", { name: "New page" })).toBeVisible()
        await expect(context.canvas.getByRole("link", { name: "All pages" })).toBeVisible()
    },
})
