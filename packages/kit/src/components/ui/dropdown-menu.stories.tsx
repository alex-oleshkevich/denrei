import { LogOutIcon, SettingsIcon } from "lucide-react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "./button"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuTrigger,
} from "./dropdown-menu"

const onSignOut = fn()

const meta = preview.meta({
    component: DropdownMenu,
    title: "Primitives/Dropdown menu",
    tags: ["autodocs"],
    render: (args) => (
        <DropdownMenu {...args}>
            <DropdownMenuTrigger render={<Button variant="outline" />}>Alex Kim</DropdownMenuTrigger>
            <DropdownMenuContent>
                <DropdownMenuItem>
                    <SettingsIcon /> Settings <DropdownMenuShortcut>G S</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    <DropdownMenuLabel>Theme</DropdownMenuLabel>
                    <DropdownMenuRadioGroup defaultValue="system">
                        <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={onSignOut}>
                    <LogOutIcon /> Sign out
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    ),
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Alex Kim" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }))
        await expect(onSignOut).toHaveBeenCalledOnce()
        await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument())
    },
})

/** Rendered open, for visual review. */
export const Open = meta.story({ args: { defaultOpen: true } })

export const OpenDark = meta.story({
    args: { defaultOpen: true },
    globals: { theme: "dark" },
    play: async ({ userEvent }) => {
        await userEvent.hover(await screen.findByRole("menuitem", { name: /Settings/ }))
    },
})

export const States = meta.story({
    parameters: { pseudo: { hover: "#state-hover", focusVisible: "#state-focus", active: "#state-active" } },
    render: () => (
        <div className="flex flex-wrap items-center gap-2">
            {(["hover", "focus", "active"] as const).map((state) => (
                <DropdownMenu key={state}>
                    <DropdownMenuTrigger id={`state-${state}`} render={<Button variant="outline" />}>
                        {state}
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                        <DropdownMenuItem>Settings</DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            ))}
        </div>
    ),
})
