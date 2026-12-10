import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { useHighlightedCode } from "../../hooks/use-highlighted-code"
import {
    CodeBlock,
    CodeBlockActions,
    CodeBlockContent,
    CodeBlockCopyButton,
    CodeBlockHeader,
    CodeBlockLine,
    CodeBlockTitle,
} from "./code-block"

const meta = preview.meta({ component: CodeBlock, title: "Primitives/CodeBlock", tags: ["autodocs"] })

const SOURCE = `export function login(form: HTMLFormElement) {
    form.addEventListener("submit", (event) => {
        event.preventDefault()
        void submit(form)
    })
}
`

type HighlightedLinesProps = { code: string; language: string }

function HighlightedLines({ code, language }: HighlightedLinesProps) {
    const lines = useHighlightedCode(code, language)
    return (
        <CodeBlockContent lineNumbers>
            {lines.map((line, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: lines have no identity
                <CodeBlockLine key={index}>{line}</CodeBlockLine>
            ))}
        </CodeBlockContent>
    )
}

const NO_CONTRAST_CHECK = {
    a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } },
}

export const Default = meta.story({
    render: () => (
        <CodeBlock className="max-w-lg">
            <CodeBlockHeader>
                <CodeBlockTitle>ui/src/login.ts</CodeBlockTitle>
                <CodeBlockActions>
                    <CodeBlockCopyButton value={SOURCE} />
                </CodeBlockActions>
            </CodeBlockHeader>
            <CodeBlockContent>{SOURCE}</CodeBlockContent>
        </CodeBlock>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Copy" })).toBeVisible()
    },
})

// The GitHub shiki themes of the registry highlighter fall under 4.5:1 for a few token colors.
export const Highlighted = meta.story({
    parameters: NO_CONTRAST_CHECK,
    render: () => (
        <CodeBlock className="max-w-lg">
            <CodeBlockHeader>
                <CodeBlockTitle>ui/src/login.ts</CodeBlockTitle>
            </CodeBlockHeader>
            <HighlightedLines code={SOURCE} language="typescript" />
        </CodeBlock>
    ),
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("preventDefault")).toBeVisible()
    },
})

export const PlainText = meta.story({
    render: () => (
        <CodeBlock className="max-w-lg" size="sm">
            <CodeBlockContent>{"$ just test\nrunning 12 tests\ntest result: ok"}</CodeBlockContent>
        </CodeBlock>
    ),
})

export const Destructive = meta.story({
    render: () => (
        <CodeBlock className="max-w-lg" variant="destructive">
            <CodeBlockContent>{"error: could not compile `denrei`"}</CodeBlockContent>
        </CodeBlock>
    ),
})

export const LongLines = meta.story({
    render: () => (
        <CodeBlock className="max-w-xs">
            <CodeBlockContent>{`const message = "${"long ".repeat(40)}"`}</CodeBlockContent>
        </CodeBlock>
    ),
})

export const Dark = meta.story({ ...Default.input, globals: { theme: "dark" } })
