import { Route } from "@/routes/$workspace/more"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../.storybook/preview"

const mobile = { viewport: { value: "mobile1", isRotated: false } }

const meta = preview.meta({
    title: "Pages/Workspace/More",
    parameters: screen,
    globals: mobile,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
})

export const Mobile = meta.story()

export const MobileDark = meta.story({ globals: { ...mobile, theme: "dark" } })
