import { Person } from "@denrei/kit/components/app/people"
import { CircleDot } from "lucide-react"
import { expect, waitFor } from "storybook/test"
import preview from "../.storybook/preview"
import { DocumentEditor } from "./DocumentEditor"
import { ReferenceChip } from "./ReferenceChip"
import { RichTextView } from "./RichTextView"
import type { RenderReference } from "./types"

const LONG_PARAGRAPH_COUNT = 60
const UI_LINE_HEIGHT = 1.5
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

export const Compact = meta.story({
    args: { markdown: COMMENT, variant: "compact" },
    play: async ({ canvasElement }) => {
        const view = canvasElement.querySelector("[data-slot=rich-text]") as HTMLElement
        const { fontSize, lineHeight } = getComputedStyle(view)
        await expect(Number.parseFloat(lineHeight) / Number.parseFloat(fontSize)).toBeCloseTo(UI_LINE_HEIGHT)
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
