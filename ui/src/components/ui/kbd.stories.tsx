import preview from "../../../.storybook/preview"
import { Kbd, KbdGroup } from "./kbd"

const meta = preview.meta({ component: Kbd, title: "Primitives/Kbd", tags: ["autodocs"] })

export const Single = meta.story({ render: () => <Kbd>?</Kbd> })

export const Group = meta.story({
    render: () => (
        <KbdGroup>
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
        </KbdGroup>
    ),
})
