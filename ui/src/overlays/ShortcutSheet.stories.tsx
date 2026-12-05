import { expect, screen } from "storybook/test"
import preview from "../../.storybook/preview"
import { ShortcutSheet, type ShortcutSheetItem } from "./ShortcutSheet"

const shortcuts: ShortcutSheetItem[] = [
    { id: "go-settings", title: "Go to settings", section: "Navigation", hotkey: ["G", "S"] },
    { id: "go-members", title: "Go to members", section: "Navigation", hotkey: ["G", "M"] },
    { id: "toggle-theme", title: "Toggle theme", section: "General", hotkey: "Mod+Shift+L" },
    { id: "show-shortcuts", title: "Show keyboard shortcuts", section: "General", hotkey: "?" },
]

const meta = preview.meta({
    component: ShortcutSheet,
    title: "Blocks/Shell/ShortcutSheet",
    tags: ["autodocs"],
    args: { open: true, onOpenChange: () => undefined, shortcuts },
})

export const Default = meta.story({
    play: async () => {
        const dialog = await screen.findByRole("dialog", { name: "Keyboard shortcuts" })
        await expect(dialog.querySelectorAll("kbd").length).toBeGreaterThan(0)
    },
})
