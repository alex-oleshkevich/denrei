import { Route } from "@/routes/reset-password.$token"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const meta = preview.meta({
    title: "Pages/Auth/Reset password",
    parameters: screen,
    render: () => (
        <AppAt to={Route.to} params={{ token: "sample-token" }} search={{ email: sampleUser.email }} user={null} />
    ),
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
