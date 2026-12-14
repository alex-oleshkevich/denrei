import { THEME_STORAGE_KEY } from "@denrei/kit/theme"
import { expect, within } from "storybook/test"
import { Route } from "@/routes/$workspace/settings/profile"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"

const meta = preview.meta({
    title: "Pages/Settings/Profile",
    parameters: screen,
    render: () => <AppAt to={Route.to} params={{ workspace: "acme" }} user={sampleUser} />,
    play: settled,
})

export const Default = meta.story()

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const ChooseDark = meta.story({
    play: async (context) => {
        await settled(context)
        await context.userEvent.click(await context.canvas.findByRole("button", { name: /Theme/ }))
        await context.userEvent.click(await within(document.body).findByText("Dark"))
        await expect(document.documentElement).toHaveClass("dark")
        await expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark")
        await expect(context.canvas.getByRole("button", { name: /Theme: Dark/ })).toBeVisible()
    },
})

export const ToggleCommandUpdatesControl = meta.story({
    globals: { theme: "light" },
    play: async (context) => {
        await settled(context)
        await expect(await context.canvas.findByRole("button", { name: /Theme: Light/ })).toBeVisible()
        await context.userEvent.keyboard("{Control>}k{/Control}")
        await context.userEvent.keyboard("toggle theme")
        await context.userEvent.keyboard("{Enter}")
        await expect(await context.canvas.findByRole("button", { name: /Theme: Dark/ })).toBeVisible()
    },
})
