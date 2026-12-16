import { fn } from "storybook/test"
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

export const ReadOnly = meta.story({})

export const PlainText = meta.story({
    args: { language: null, onLanguageChange: fn() },
})

export const ChangesLanguage = meta.story({
    args: { onLanguageChange: fn() },
})

export const LongLine = meta.story({
    args: { code: "x".repeat(300), children: <code>{"x".repeat(300)}</code> },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
