import { expect, fn, screen } from "storybook/test"
import preview from "../.storybook/preview"
import { CodeBlockFrame } from "./CodeBlockFrame"

const code = 'fn main() {\n    println!("hello");\n}'

const meta = preview.meta({
    title: "Components/Code block frame",
    tags: ["autodocs"],
    component: CodeBlockFrame,
    args: { code, language: "rust", children: <code>{code}</code> },
    decorators: [
        (Story) => (
            <div className="max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const ReadOnly = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /Copy/ })).toBeVisible()
        await expect(canvas.queryByRole("button", { name: /Code language/ })).toBeNull()
    },
})

export const PlainText = meta.story({
    args: { language: null, onLanguageChange: fn() },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Code language: Plain text" })).toBeVisible()
    },
})

export const ChangesLanguage = meta.story({
    args: { onLanguageChange: fn() },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Code language: rust" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "python" }))
        await expect(args.onLanguageChange).toHaveBeenCalledWith("python")
    },
})

export const LongLine = meta.story({
    args: { code: "x".repeat(300), children: <code>{"x".repeat(300)}</code> },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
