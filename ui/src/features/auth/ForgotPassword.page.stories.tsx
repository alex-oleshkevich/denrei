import { Route } from "@/routes/forgot-password"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const meta = preview.meta({
    title: "Pages/Auth/Forgot password",
    parameters: screen,
    render: () => <AppAt to={Route.to} user={null} />,
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
