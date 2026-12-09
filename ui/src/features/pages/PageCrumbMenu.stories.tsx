import { HttpResponse, http } from "msw"
import { expect, screen, waitFor } from "storybook/test"
import { Route } from "@/routes/$workspace/pages.$page_ref"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { PageCrumbMenu } from "./PageCrumbMenu"
import { samplePageDetail, sampleTreePages } from "./pages-sample"

const sso = sampleTreePages[2] as (typeof sampleTreePages)[number]
const handbook = sampleTreePages[0] as (typeof sampleTreePages)[number]
const crumb = ({ page_id, title, icon }: (typeof sampleTreePages)[number]) => ({ page_id, title, icon })
const nested = samplePageDetail({ ...sso, ancestors: [crumb(handbook)], children: [] })

const meta = preview.meta({
    title: "Blocks/Pages/PageCrumbMenu",
    component: PageCrumbMenu,
    args: { workspace: "acme", project_id: null, crumb: crumb(sso), isCurrent: true, selectedId: sso.page_id },
    parameters: screenParameters,
    render: () => (
        <AppAt
            to={Route.to}
            params={{ workspace: "acme", page_ref: `sso-rollout-${nested.page_id}` }}
            user={sampleUser}
        />
    ),
    beforeEach: ({ msw }) =>
        msw.use(
            http.get("/api/workspaces/acme/pages/:pageId", () => HttpResponse.json(nested)),
            http.get("/api/workspaces/acme/pages", () => HttpResponse.json(sampleTreePages)),
        ),
})

export const Open = meta.story({
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Page title" })
        const { canvas, userEvent } = context
        await userEvent.click(await canvas.findByRole("button", { name: "SSO rollout: pages nearby" }))
        await waitFor(() => expect(screen.getByText("In Mobile handbook")).toBeVisible())
        await expect(screen.getByRole("option", { name: "On-call" })).toBeVisible()
    },
})

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const Ancestor = meta.story({
    play: async (context) => {
        await settled(context)
        await context.canvas.findByRole("textbox", { name: "Page title" })
        const { canvas, userEvent } = context
        await userEvent.click(await canvas.findByRole("button", { name: "Mobile handbook: open or pick a subpage" }))
        await waitFor(() => expect(screen.getByRole("option", { name: /SSO rollout/ })).toBeVisible())
    },
})
