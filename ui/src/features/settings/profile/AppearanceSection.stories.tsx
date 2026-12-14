import { expect, fn, within } from "storybook/test"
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

export const Light = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /Theme: Light/ })).toBeVisible()
    },
})

export const Dark = meta.story({
    args: { theme: "dark" },
    globals: { theme: "dark" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /Theme: Dark/ })).toBeVisible()
    },
})

export const System = meta.story({
    args: { theme: "system" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /Theme: System/ })).toBeVisible()
    },
})

export const Open = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Theme/ }))
        await expect(await within(document.body).findByText("System")).toBeVisible()
    },
})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const ChangeTheme = meta.story({
    play: async ({ canvas, userEvent }) => {
        onChangeTheme.mockClear()
        await userEvent.click(canvas.getByRole("button", { name: /Theme/ }))
        await userEvent.click(await within(document.body).findByText("Dark"))
        await expect(onChangeTheme).toHaveBeenCalledWith("dark")
    },
})
