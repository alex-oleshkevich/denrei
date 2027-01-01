import { SquarePen, Sticker } from "lucide-react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { DockedPanel } from "./docked-panel"

const meta = preview.meta({
    title: "Components/Docked panel",
    tags: ["autodocs"],
    component: DockedPanel,
    args: {
        title: "Notes",
        icon: <Sticker />,
        onClose: fn(),
        actions: (
            <Button variant="ghost" size="icon-sm" aria-label="New note">
                <SquarePen />
            </Button>
        ),
        children: <p className="p-4 text-fg-secondary text-ui">The panel holds what belongs to the content.</p>,
    },
    decorators: [
        (Story) => (
            <div className="@container/panel relative flex h-96 justify-between">
                <p className="p-4 text-fg-secondary text-ui">Content</p>
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const LongTitleWithoutActions = meta.story({
    args: { title: "Notes about the release of the server and the runner", actions: undefined },
})

export const Phone = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
