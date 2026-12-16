import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { AppearanceSection } from "./AppearanceSection"

const onChangeTheme = fn()

const meta = preview.meta({
    title: "Blocks/Settings/Appearance",
    component: AppearanceSection,
    parameters: { layout: "padded" },
    args: { theme: "light", onChangeTheme },
    decorators: [
        (Story) => (
            <div className="max-w-2xl">
                <Story />
            </div>
        ),
    ],
})

export const Light = meta.story({})

export const Dark = meta.story({
    args: { theme: "dark" },
    globals: { theme: "dark" },
})

export const System = meta.story({
    args: { theme: "system" },
})

export const Open = meta.story({})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const ChangeTheme = meta.story({})
