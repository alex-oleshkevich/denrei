import { fn } from "storybook/test"
import { type CommandEnv, useCommandHotkeys } from "@/commands"

const env = { navigate: fn(), toggleTheme: fn() } as unknown as CommandEnv

export function KeyboardHost() {
    useCommandHotkeys(env)
    return null
}
