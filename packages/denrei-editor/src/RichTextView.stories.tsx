import { Person } from "@denrei/kit/components/app/people"
import { CircleDot } from "lucide-react"
import { expect, spyOn, waitFor } from "storybook/test"
import preview from "../.storybook/preview"
import { DocumentEditor } from "./DocumentEditor"
import { ReferenceChip } from "./ReferenceChip"
import { RichTextView } from "./RichTextView"
import { MEDIA_MARKDOWN, resolveSampleFile } from "./test/sample-files"
import type { RenderReference } from "./types"

const MERMAID_LOAD_MS = 10_000
const LONG_PARAGRAPH_COUNT = 60
const UI_LINE_HEIGHT = 1.5
const DEEP_NESTING = 80
const READING_COLUMN_PX = 608
const CODE_SIZE_RATIO = 0.875

const SAMPLE = `# Checkout retries

Card payments fail when the bank asks for a second check. Ask [[user:u1]] before you change [[issue:i1]]; [[issue:gone]] was closed.

## What we know

- The retry runs **twice** and the second call has no token.
- It happens only with *saved* cards.
- ~~Network timeouts~~ are ruled out.

1. Open the checkout.
2. Pay with a saved card.

### Follow-up

- [x] Add logging around the retry
- [ ] Write a regression test

> Do not ship a fix before the bank confirms the flow.

\`\`\`ts
await retry(charge, { attempts: 2 })
\`\`\`

Read the [incident notes](https://example.com/incidents/42) or mail [support](mailto:support@example.com). Use \`just deploy-dev\` for a dry run.

---

The fix ships with the next release.`

const COMMENT = "Agreed with [[user:u1]]. I moved the retry into **one** place, see [[issue:i1]]."

const COMMENT_WITH_HEADINGS = "# Plan\n\n## Steps\n\n### Detail\n\nShip it."

const HOSTILE = `[click me](javascript:alert(1)) and <javascript:alert(1)>

[data link](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==) ![tracking pixel](https://tracker.example/p.png)

Before <img src=x onerror=alert(1)> after.

<script>alert(1)</script>

<iframe src="https://example.com"></iframe>`

const LONG_CODE = `\`\`\`sh
curl --request POST --header "Content-Type: application/json" --data '{"retry":{"attempts":2,"backoff":"exponential"}}' https://example.com/api/v1/payments/retry
\`\`\``

const LONG_CONTENT = Array.from(
    { length: LONG_PARAGRAPH_COUNT },
    (_, index) =>
        `Paragraph ${index + 1} of a long description, with **bold** text, a mention of [[user:u1]] and a very long unbroken link https://example.com/releases/spring-update/checklists/production/rollout-plan-${index + 1}.`,
).join("\n\n")

const renderReference: RenderReference = ({ kind, id }) => {
    if (kind === "user" && id === "u1") {
        return (
            <ReferenceChip
                label="Mira Chen"
                person
                icon={<Person person={{ name: "Mira Chen", hue: "indigo" }} size={16} />}
            />
        )
    }
    if (kind === "issue" && id === "i1")
        return <ReferenceChip label="Card payments fail on retry" icon={<CircleDot />} />
    return <ReferenceChip label={id} missing />
}

const meta = preview.meta({
    component: RichTextView,
    title: "Components/Rich text view",
    tags: ["autodocs"],
    args: { markdown: SAMPLE, renderReference },
})

export const Default = meta.story({
    play: async ({ canvas, canvasElement }) => {
        await expect(canvas.getByRole("heading", { level: 1, name: "Checkout retries" })).toBeVisible()
        await expect(canvas.getByRole("heading", { level: 2, name: "What we know" })).toBeVisible()
        await expect(canvas.getByRole("heading", { level: 3, name: "Follow-up" })).toBeVisible()
        await expect(canvas.getByRole("checkbox", { name: "Done" })).toBeChecked()
        await expect(canvas.getByRole("checkbox", { name: "Not done" })).not.toBeChecked()
        await expect(canvasElement.querySelector("ol")).toHaveTextContent("Pay with a saved card.")
        await expect(canvasElement.querySelector("blockquote")).toHaveTextContent("Do not ship a fix")
        await expect(canvasElement.querySelector("pre code")).toHaveTextContent("await retry(charge")
        await expect(canvas.getByRole("link", { name: "incident notes" })).toHaveAttribute(
            "rel",
            "noopener noreferrer nofollow",
        )
        await expect(canvas.getByText("@Mira Chen")).toBeVisible()
        await expect(canvas.getByRole("img", { name: "Missing" })).toBeVisible()

        const loaded = performance.getEntriesByType("resource").map((entry) => entry.name)
        await expect(loaded.filter((name) => /tiptap|prosemirror/i.test(name))).toEqual([])
    },
})

export const DefaultDark = meta.story({ ...Default.input, name: "Default dark", globals: { theme: "dark" } })

export const Reading = meta.story({
    decorators: [
        (Story) => (
            <div className="mx-auto max-w-doc">
                <Story />
            </div>
        ),
    ],
    play: async ({ canvasElement }) => {
        const view = canvasElement.querySelector<HTMLElement>("[data-slot=rich-text]") as HTMLElement
        const style = (selector: string) => getComputedStyle(canvasElement.querySelector(selector) as Element)
        const body = style("p")
        await expect(body.fontSize).toBe("16px")
        await expect(body.lineHeight).toBe("26px")
        await expect(style("h1").fontSize).toBe("28px")
        await expect(style("h2").fontSize).toBe("22px")
        await expect(style("h3").fontSize).toBe("18px")
        await expect(style("h2").marginTop).toBe("32px")
        await expect(style("h2 + ul").marginTop).toBe("8px")
        await expect(style("ul + ol").marginTop).toBe("14px")
        await expect(style("li + li").marginTop).toBe("4px")
        await expect(style("p code").fontSize).toBe("14px")
        await expect(style("pre").fontSize).toBe("14px")
        await expect(view.getBoundingClientRect().width).toBeLessThanOrEqual(READING_COLUMN_PX)
    },
})

export const ReadingDark = meta.story({ ...Reading.input, name: "Reading dark", globals: { theme: "dark" } })

export const ReadingMobile = meta.story({
    ...Reading.input,
    name: "Reading mobile",
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const Compact = meta.story({
    args: { markdown: COMMENT, variant: "compact" },
    play: async ({ canvasElement }) => {
        const view = canvasElement.querySelector("[data-slot=rich-text]") as HTMLElement
        const { fontSize, lineHeight } = getComputedStyle(view)
        await expect(Number.parseFloat(lineHeight) / Number.parseFloat(fontSize)).toBeCloseTo(UI_LINE_HEIGHT)
    },
})

export const CompactHeadings = meta.story({
    args: { markdown: COMMENT_WITH_HEADINGS, variant: "compact" },
    play: async ({ canvasElement }) => {
        const size = (selector: string) =>
            Number.parseFloat(getComputedStyle(canvasElement.querySelector(selector) as Element).fontSize)
        await expect(size("h1")).toBeCloseTo(24.5)
        await expect(size("h2")).toBeCloseTo(19.25)
        await expect(size("h3")).toBeCloseTo(15.75)
    },
})

export const CompactDark = meta.story({ ...Compact.input, name: "Compact dark", globals: { theme: "dark" } })

export const Empty = meta.story({
    args: { markdown: "", empty: <span className="text-fg-tertiary">No description</span> },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("No description")).toBeVisible()
    },
})

export const Hostile = meta.story({
    args: { markdown: HOSTILE },
    play: async ({ canvas, canvasElement }) => {
        await expect(canvas.queryAllByRole("link")).toEqual([])
        await expect(canvasElement.querySelector("img, script, iframe")).toBeNull()
        await expect(canvas.getByText(/Before\s+after\./)).toBeVisible()
        await expect(canvas.getByText("<script>alert(1)</script>")).toBeVisible()
        await expect(canvas.getByText('<iframe src="https://example.com"></iframe>')).toBeVisible()
    },
})

export const DeepNesting = meta.story({
    name: "Deep nesting",
    args: { markdown: `${">".repeat(DEEP_NESTING)} The innermost quote` },
    play: async ({ canvas, canvasElement }) => {
        await expect(canvasElement.querySelector("blockquote")).toBeVisible()
        await expect(canvas.getByText(/The innermost quote/)).toBeVisible()
    },
})

export const LongContent = meta.story({
    name: "Long content",
    args: { markdown: LONG_CONTENT },
    play: async ({ canvasElement }) => {
        const view = canvasElement.querySelector<HTMLElement>("[data-slot=rich-text]")
        await expect(view?.scrollWidth).toBe(view?.clientWidth)
    },
})

export const SameHeightAsEditor = meta.story({
    name: "Same height as editor",
    render: (args) => (
        <div className="grid grid-cols-2 items-start gap-6">
            <div data-testid="view">
                <RichTextView {...args} />
            </div>
            <div data-testid="editor">
                <DocumentEditor
                    value={args.markdown}
                    renderReference={renderReference}
                    editable={false}
                    aria-label="Description"
                />
            </div>
        </div>
    ),
    play: async ({ canvas }) => {
        await canvas.findByRole("textbox", { name: "Description" })
        const height = (testId: string) => Math.round(canvas.getByTestId(testId).getBoundingClientRect().height)
        await waitFor(() => expect(height("editor")).toBe(height("view")))
    },
})

export const NarrowCode = meta.story({
    ...SameHeightAsEditor.input,
    name: "Narrow code",
    args: { markdown: LONG_CODE },
    decorators: [
        (Story) => (
            <div className="w-[700px] max-w-full">
                <Story />
            </div>
        ),
    ],
    play: async (context) => {
        await SameHeightAsEditor.input.play?.(context)
        const code = context.canvas.getByTestId("view").querySelector("pre") as HTMLElement
        await expect(code.scrollWidth).toBe(code.clientWidth)
    },
})

const CODE_SAMPLE = `\`\`\`ts
export async function charge(id: string): Promise<number> {
    return await retry(() => pay(id), 2)
}
\`\`\`

\`\`\`rust
fn main() {
    println!("retry twice");
}
\`\`\`

\`\`\`brainfuck
+++[>++<-]
\`\`\`

\`\`\`
no language
\`\`\``

export const Code = meta.story({
    args: { markdown: CODE_SAMPLE },
    play: async ({ canvasElement }) => {
        const blocks = canvasElement.querySelectorAll("pre code")
        await waitFor(() => expect(blocks[0]?.querySelector(".code-token")).toBeInTheDocument(), { timeout: 5000 })
        await waitFor(() => expect(blocks[1]?.querySelector(".code-token")).toBeInTheDocument())
        await expect(blocks[2]?.querySelector(".code-token")).not.toBeInTheDocument()
        await expect(blocks[3]?.querySelector(".code-token")).not.toBeInTheDocument()
    },
})

export const CodeDark = meta.story({ ...Code.input, name: "Code dark", globals: { theme: "dark" } })

export const Media = meta.story({
    args: { markdown: MEDIA_MARKDOWN, resolveFile: resolveSampleFile },
    play: async ({ canvas }) => {
        await canvas.findByRole("img", { name: "mountains.svg" })
        await expect(await canvas.findByRole("link", { name: "Download retry-report.pdf" })).toBeInTheDocument()
    },
})

export const Embed = meta.story({
    args: {
        markdown:
            "Watch this:\n\nhttps://youtu.be/dQw4w9WgXcQ\n\nNot embedded: https://youtu.be/dQw4w9WgXcQ and\n\nhttps://example.com/video",
    },
    play: async ({ canvas, canvasElement }) => {
        await waitFor(() => expect(canvasElement.querySelectorAll("iframe")).toHaveLength(1))
        await expect(canvas.getByRole("link", { name: "https://example.com/video" })).toBeInTheDocument()
    },
})

const RICH_BLOCKS = `> [!NOTE]
> Retries are capped at **two** attempts.

> [!TIP]
> Run \`just deploy-dev\` for a dry run.

> [!WARNING]
> The second call has no token.

> [!CAUTION]
> Do not ship before the bank confirms.

<details>
<summary>Why do saved cards fail?</summary>

The bank asks for a second check.

- first
- second

</details>

\`\`\`rust
fn main() {}
\`\`\``

export const RichBlocks = meta.story({
    name: "Rich blocks",
    args: { markdown: RICH_BLOCKS },
    play: async ({ canvas, canvasElement, userEvent }) => {
        await expect(canvasElement.querySelectorAll("[data-slot=callout]")).toHaveLength(4)
        await expect(canvas.getByRole("img", { name: "Caution" })).toBeVisible()

        const summary = canvas.getByText("Why do saved cards fail?")
        await expect(canvas.getByText("The bank asks for a second check.")).not.toBeVisible()
        await userEvent.click(summary)
        await expect(canvas.getByText("The bank asks for a second check.")).toBeVisible()

        const write = spyOn(navigator.clipboard, "writeText").mockResolvedValue()
        await userEvent.click(canvas.getByRole("button", { name: "Copy code" }))
        await expect(write).toHaveBeenCalledWith("fn main() {}")
    },
})

export const RichBlocksDark = meta.story({ ...RichBlocks.input, name: "Rich blocks dark", globals: { theme: "dark" } })

export const Table = meta.story({
    args: { markdown: "| Name    | Count |\n| ------- | ----: |\n| retries | 2     |\n| ids     | 14    |" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("columnheader", { name: "Name" })).toBeVisible()
        await expect(canvas.getAllByRole("row")).toHaveLength(3)
        await expect(canvas.getByRole("cell", { name: "14" })).toHaveStyle({ textAlign: "right" })
    },
})

export const TableDark = meta.story({ ...Table.input, name: "Table dark", globals: { theme: "dark" } })

export const Diagram = meta.story({
    args: { markdown: "```mermaid\nflowchart LR\n    A --> B\n```" },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("img", { name: "Diagram" }).querySelector("svg")).toBeTruthy(), {
            timeout: MERMAID_LOAD_MS,
        })
    },
})

const COLORS =
    "Hex `#3b82f6`, short `#fff`, black `#000`, rgb `rgb(59 130 246)`, hsl `hsl(217 91% 60%)`, named `rebeccapurple`, plain `npm run dev`, token `var(--accent)`.\n\n## Heading with `#3b82f6` code"

export const ColorCode = meta.story({
    args: { markdown: COLORS },
    play: async ({ canvasElement }) => {
        await expect(canvasElement.querySelectorAll("code.color-code")).toHaveLength(7)
        await expect(canvasElement.querySelectorAll("code:not(.color-code)")).toHaveLength(2)
        const code = canvasElement.querySelector("h2 code") as HTMLElement
        const heading = Number.parseFloat(getComputedStyle(code.parentElement as HTMLElement).fontSize)
        await expect(Number.parseFloat(getComputedStyle(code).fontSize)).toBeCloseTo(heading * CODE_SIZE_RATIO)
    },
})

export const ColorCodeDark = meta.story({ ...ColorCode.input, name: "Color code dark", globals: { theme: "dark" } })

export const ColorCodeMobile = meta.story({
    ...ColorCode.input,
    name: "Color code mobile",
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
