import { Person } from "@denrei/kit/components/app/people"
import { CircleDot } from "lucide-react"
import preview from "../.storybook/preview"
import { DocumentEditor } from "./DocumentEditor"
import { ReferenceChip } from "./ReferenceChip"
import { RichTextView } from "./RichTextView"
import { MEDIA_MARKDOWN, resolveSampleFile } from "./test/sample-files"
import type { RenderReference } from "./types"

const LONG_PARAGRAPH_COUNT = 60
const DEEP_NESTING = 80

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

export const Default = meta.story({})

export const DefaultDark = meta.story({ ...Default.input, name: "Default dark", globals: { theme: "dark" } })

export const Reading = meta.story({
    decorators: [
        (Story) => (
            <div className="mx-auto max-w-doc">
                <Story />
            </div>
        ),
    ],
})

export const ReadingDark = meta.story({ ...Reading.input, name: "Reading dark", globals: { theme: "dark" } })

export const ReadingMobile = meta.story({
    ...Reading.input,
    name: "Reading mobile",
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const Compact = meta.story({
    args: { markdown: COMMENT, variant: "compact" },
})

export const CompactHeadings = meta.story({
    args: { markdown: COMMENT_WITH_HEADINGS, variant: "compact" },
})

export const CompactDark = meta.story({ ...Compact.input, name: "Compact dark", globals: { theme: "dark" } })

export const Empty = meta.story({
    args: { markdown: "", empty: <span className="text-fg-tertiary">No description</span> },
})

export const Hostile = meta.story({
    args: { markdown: HOSTILE },
})

export const DeepNesting = meta.story({
    name: "Deep nesting",
    args: { markdown: `${">".repeat(DEEP_NESTING)} The innermost quote` },
})

export const LongContent = meta.story({
    name: "Long content",
    args: { markdown: LONG_CONTENT },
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
})

export const CodeDark = meta.story({ ...Code.input, name: "Code dark", globals: { theme: "dark" } })

export const Media = meta.story({
    args: { markdown: MEDIA_MARKDOWN, resolveFile: resolveSampleFile },
})

export const Embed = meta.story({
    args: {
        markdown:
            "Watch this:\n\nhttps://youtu.be/dQw4w9WgXcQ\n\nNot embedded: https://youtu.be/dQw4w9WgXcQ and\n\nhttps://example.com/video",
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
})

export const RichBlocksDark = meta.story({ ...RichBlocks.input, name: "Rich blocks dark", globals: { theme: "dark" } })

export const Table = meta.story({
    args: { markdown: "| Name    | Count |\n| ------- | ----: |\n| retries | 2     |\n| ids     | 14    |" },
})

export const TableDark = meta.story({ ...Table.input, name: "Table dark", globals: { theme: "dark" } })

export const Diagram = meta.story({
    args: { markdown: "```mermaid\nflowchart LR\n    A --> B\n```" },
})

const COLORS =
    "Hex `#3b82f6`, short `#fff`, black `#000`, rgb `rgb(59 130 246)`, hsl `hsl(217 91% 60%)`, named `rebeccapurple`, plain `npm run dev`, token `var(--accent)`.\n\n## Heading with `#3b82f6` code"

export const ColorCode = meta.story({
    args: { markdown: COLORS },
})

export const ColorCodeDark = meta.story({ ...ColorCode.input, name: "Color code dark", globals: { theme: "dark" } })

export const ColorCodeMobile = meta.story({
    ...ColorCode.input,
    name: "Color code mobile",
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
