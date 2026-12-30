import { HttpResponse, http } from "msw"
import { Route } from "@/routes/$workspace/settings/profile"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const meta = preview.meta({
    title: "Pages/Settings/Profile",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/me", async ({ request }) =>
                HttpResponse.json({ ...sampleUser, ...((await request.json()) as object) }),
            ),
        )
    },
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const ChooseDark = meta.story({})

export const ToggleCommandUpdatesControl = meta.story({
    globals: { theme: "light" },
})
