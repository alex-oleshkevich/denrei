import preview from "../../.storybook/preview"
import { HotkeyHint } from "./HotkeyHint"

const meta = preview.meta({ component: HotkeyHint, title: "Blocks/Shell/HotkeyHint", tags: ["autodocs"] })

export const Chord = meta.story({ args: { hotkey: "Mod+Shift+L" } })

export const Sequence = meta.story({ args: { hotkey: ["G", "S"] } })
