import { ScreenAt, screen } from "@/test/screen-story"
import preview from "../../.storybook/preview"
import { DetailLoading } from "./DetailLoading"

const meta = preview.meta({
    component: DetailLoading,
    title: "Blocks/Shell/Detail loading",
    args: { label: "Loading issue", phoneTitle: "MOB-12" },
    parameters: screen,
    render: (args) => (
        <ScreenAt path="/acme/issue/MOB-12">
            <DetailLoading {...args} />
        </ScreenAt>
    ),
})

export const Default = meta.story()

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
