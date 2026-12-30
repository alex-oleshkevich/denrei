import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { NotificationsSection } from "./NotificationsSection"

const meta = preview.meta({
    title: "Blocks/Settings/Notifications",
    component: NotificationsSection,
    parameters: { layout: "padded" },
    args: { isEmailOnAgentStop: true, onToggleEmailOnAgentStop: fn() },
    decorators: [
        (Story) => (
            <div className="max-w-2xl">
                <Story />
            </div>
        ),
    ],
})

export const On = meta.story({})

export const Off = meta.story({
    args: { isEmailOnAgentStop: false },
})
