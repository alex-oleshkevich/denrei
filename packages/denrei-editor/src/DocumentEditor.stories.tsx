import { Button } from "@denrei/kit/components/ui/button"
import { INTERACTION_BUDGET_MS, p95ToFrameReady } from "@denrei/kit/test/perf"
import { Editor } from "@tiptap/core"
import { StarterKit } from "@tiptap/starter-kit"
import { type ComponentType, useRef, useState } from "react"
import { expect, fn, spyOn, waitFor, within } from "storybook/test"
import preview from "../.storybook/preview"
import BlockHandle from "./block-handle"
import { DocumentEditor } from "./DocumentEditor"
import { expectHostileBodiesOpenReadOnly } from "./test/hostile-bodies"
import { chipFor, HOSTILE_BODIES, PAGE_REFERENCE, REFERENCES, renderByName } from "./test/sample-data"
import { IMAGE_ID, MEDIA_MARKDOWN, resolveSampleFile, uploadSampleFile } from "./test/sample-files"
import type { ReferenceSource } from "./types"

const MERMAID_LOAD_MS = 10_000
const PERF_BLOCK_COUNT = 500
const PERF_REFERENCE_EVERY = 10
const COMMIT_WAIT_MS = 1500
const HOSTILE_PASTE_BUDGET_MS = 500
const SETTLE_MS = 300
const CARET_TOLERANCE_PX = 2

const LONG_CONTENT = `# Release checklist for the spring update

The spring update ships the new onboarding flow, the reworked billing page and a long list of fixes. This document lists what has to happen before the release goes out, who owns each step and what we check afterwards.

## Before the release

- [x] Freeze the release branch
- [x] Run the full regression suite on staging
- [ ] Update the changelog with every user-facing change
- [ ] Send the release notes to support

1. Tag the release commit.
2. Build the production images.
3. Roll out to ten percent of the workspaces, then watch the error rate for an hour.

> If the error rate rises above the baseline, stop the rollout and page the on-call engineer.

### Commands

\`\`\`sh
git tag -a v4.2.0 -m "Spring update"
git push origin v4.2.0
\`\`\`

Use \`just deploy-dev\` for a dry run first. A very long unbroken token such as https://example.com/releases/spring-update/checklists/production/rollout-plan-with-a-very-long-path must wrap.

---

## After the release

Check the dashboards, read the support queue and write a short summary of what went well and what did not.

- [ ] Write the summary
- [ ] Close the release issue`

const PERF_CONTENT = Array.from({ length: PERF_BLOCK_COUNT }, (_, index) =>
    index % PERF_REFERENCE_EVERY === 0
        ? `Paragraph ${index + 1} asks [[user:u1]] about [[issue:i1]].`
        : `Paragraph ${index + 1} of a long document, with **bold** and *italic* text.`,
).join("\n\n")

const BLOCKS = "First paragraph\n\n## Second heading\n\nThird paragraph"

const withGutter = (Story: ComponentType) => (
    <div className="pl-8">
        <Story />
    </div>
)

const blockTexts = (editor: HTMLElement) => [...editor.children].map((block) => block.textContent)

const renderByHandle = chipFor((person) => person.handle)

const REFERENCED = "Ask [[user:u1]] about [[issue:i1]] and [[issue:i2]]. [[user:gone]] left the team."

const pastCommitDelay = () => new Promise((resolve) => setTimeout(resolve, COMMIT_WAIT_MS))

const meta = preview.meta({
    component: DocumentEditor,
    title: "Components/Document editor",
    tags: ["autodocs"],
    args: {
        value: "# Title\n\nSome **bold** text",
        onCommit: fn(),
        placeholder: "Add description…",
        minHeight: "10rem",
        "aria-label": "Description",
        upload: uploadSampleFile,
        resolveFile: resolveSampleFile,
    },
})

export const Default = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await expect(editor.querySelector("h1")).toHaveTextContent("Title")
        await expect(editor.querySelector("strong")).toHaveTextContent("bold")

        await userEvent.click(editor)
        await userEvent.tab()
        await expect(args.onCommit).not.toHaveBeenCalled()

        await userEvent.type(editor, "abc")
        await waitFor(() => expect(args.onCommit).toHaveBeenCalled(), { timeout: COMMIT_WAIT_MS })
        await expect(args.onCommit).toHaveBeenCalledOnce()
        await expect(args.onCommit).toHaveBeenCalledWith(expect.stringMatching(/abc$/))
    },
})

const DIAGRAM_VALUE = "```mermaid\nflowchart LR\n    A --> B\n```\n\nAfter the diagram"

export const Diagram = meta.story({
    args: { value: DIAGRAM_VALUE },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await waitFor(() => expect(editor.querySelector("[role=img] svg")).toBeTruthy(), { timeout: MERMAID_LOAD_MS })

        await userEvent.click(canvas.getByRole("img", { name: "Diagram" }))
        await waitFor(() => expect(editor.querySelector("[role=img]")).toBeNull())
        await userEvent.tab()
        await waitFor(() => expect(editor.querySelector("[role=img] svg")).toBeTruthy(), { timeout: MERMAID_LOAD_MS })
        await expect(args.onCommit).not.toHaveBeenCalled()
    },
})

export const NewDiagramOpensInEditMode = meta.story({
    args: { value: "" },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor)
        await userEvent.keyboard("```mermaid ")
        await userEvent.keyboard("flowchart LR")
        await expect(editor.querySelector("code")).toHaveTextContent("flowchart LR")
        await expect(editor.querySelector("[role=alert]")).toBeNull()
        await expect(editor.querySelector("[role=img]")).toBeNull()
    },
})

export const DiagramDark = meta.story({ ...Diagram.input, name: "Diagram dark", globals: { theme: "dark" } })

export const DiagramReadOnly = meta.story({
    name: "Diagram read only",
    args: { value: DIAGRAM_VALUE, editable: false },
    play: async ({ canvas }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await waitFor(() => expect(editor.querySelector("[role=img] svg")).toBeTruthy(), { timeout: MERMAID_LOAD_MS })
        await expect(canvas.getByRole("img", { name: "Diagram" })).not.toHaveFocus()
    },
})

export const ColorCode = meta.story({
    name: "Color code",
    args: { value: "Brand `#3b82f6`, plain `npm run dev`" },
    play: async ({ canvas }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await expect(editor.querySelectorAll(".color-code")).toHaveLength(1)
    },
})

export const Empty = meta.story({
    args: { value: "" },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await expect(editor.querySelector("[data-placeholder='Add description…']")).toBeInTheDocument()

        await userEvent.type(editor, "abc")
        await userEvent.tab()
        await expect(args.onCommit).toHaveBeenCalledOnce()
        await expect(args.onCommit).toHaveBeenCalledWith("abc")
    },
})

export const EmptyWithPlaceholder = meta.story({
    name: "Empty with placeholder",
    args: { value: "" },
    play: async ({ canvas }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const paragraph = editor.querySelector("p.is-editor-empty") as HTMLElement
        await expect(paragraph.getBoundingClientRect().height).toBeCloseTo(
            Number.parseFloat(getComputedStyle(paragraph).lineHeight),
            0,
        )
    },
})

export const EmptyWithPlaceholderMobile = meta.story({
    ...EmptyWithPlaceholder.input,
    name: "Empty with placeholder mobile",
    args: {
        value: "",
        placeholder: "Describe the problem, the steps to reproduce it and what you expected to happen instead",
    },
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const paragraph = editor.querySelector("p.is-editor-empty") as HTMLElement
        await expect(paragraph.getBoundingClientRect().height).toBeGreaterThanOrEqual(paragraph.scrollHeight)
    },
})

export const ReadOnly = meta.story({
    name: "Read only",
    args: { editable: false, value: LONG_CONTENT },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await expect(editor).toHaveAttribute("contenteditable", "false")
        await expect(canvas.queryByRole("button", { name: /actions$/ })).not.toBeInTheDocument()

        await userEvent.click(editor)
        await userEvent.tab()
        await pastCommitDelay()
        await expect(args.onCommit).not.toHaveBeenCalled()
    },
})

export const LongContent = meta.story({
    args: { value: LONG_CONTENT },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor)
        await userEvent.tab()
        await pastCommitDelay()
        await expect(args.onCommit).not.toHaveBeenCalled()
    },
})

export const SlashMenu = meta.story({
    name: "Slash menu",
    args: { value: "" },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(editor, "/")
        const menu = await within(document.body).findByRole("listbox", { name: "Insert block" })
        const slash = canvas.getByText("/", { selector: ".suggestion" })
        await waitFor(() => {
            expect(menu.getBoundingClientRect().top).toBeGreaterThanOrEqual(slash.getBoundingClientRect().bottom)
            expect(
                Math.abs(menu.getBoundingClientRect().left - slash.getBoundingClientRect().left),
            ).toBeLessThanOrEqual(CARET_TOLERANCE_PX)
        })

        const first = within(menu).getByRole("option", { name: "Text" })
        await expect(editor).toHaveAttribute("aria-controls", menu.id)
        await waitFor(() => expect(editor).toHaveAttribute("aria-activedescendant", first.id))

        await userEvent.keyboard("{ArrowUp}")
        const last = within(menu).getByRole("option", { name: "File" })
        await waitFor(() => expect(editor).toHaveAttribute("aria-activedescendant", last.id))
        await expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(menu.getBoundingClientRect().bottom)
    },
})

export const SlashTurnsIntoList = meta.story({
    name: "Slash turns into list",
    args: { value: "" },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const page = within(document.body)
        await userEvent.type(editor, "/num")
        await waitFor(() => expect(page.getAllByRole("option")).toHaveLength(1))
        await expect(page.getByRole("option", { name: /Numbered list/ })).toHaveAttribute("aria-selected", "true")

        await userEvent.keyboard("{Enter}")
        await expect(editor.querySelector("ol > li")).toBeInTheDocument()
        await expect(editor.textContent).toBe("")
        await waitFor(() => expect(page.queryByRole("listbox")).toBeNull())

        await userEvent.tab()
        await expect(args.onCommit).toHaveBeenCalledWith(expect.not.stringContaining("/num"))
    },
})

export const SlashTabPicks = meta.story({
    name: "Slash tab picks",
    args: { value: "" },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const page = within(document.body)
        await userEvent.type(editor, "/head")
        await waitFor(() => expect(page.getAllByRole("option")).toHaveLength(3))

        await userEvent.keyboard("{ArrowDown}{Tab}Plan")
        await expect(editor.querySelector("h2")).toHaveTextContent("Plan")
        await expect(editor.textContent).toBe("Plan")
    },
})

export const SlashClickPicks = meta.story({
    name: "Slash click picks",
    args: { value: "" },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(editor, "/")
        await userEvent.click(await within(document.body).findByRole("option", { name: /Quote/ }))
        await expect(editor.querySelector("blockquote")).toBeInTheDocument()
        await expect(editor.textContent).toBe("")
    },
})

export const SlashOutsideClick = meta.story({
    name: "Slash outside click",
    args: { value: "" },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const page = within(document.body)
        await userEvent.type(editor, "/")
        await page.findByRole("listbox", { name: "Insert block" })

        await userEvent.click(document.body)
        await waitFor(() => expect(page.queryByRole("listbox")).toBeNull())
        await expect(editor).not.toHaveAttribute("aria-controls")
    },
})

export const SlashInCode = meta.story({
    name: "Slash in code",
    args: { value: "" },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const page = within(document.body)
        await userEvent.type(editor, "/code")
        await waitFor(() => expect(page.getAllByRole("option")).toHaveLength(1))
        await userEvent.keyboard("{Enter}")
        await expect(editor.querySelector("pre")).toBeInTheDocument()

        await userEvent.keyboard("x /")
        await expect(editor.querySelector("pre")).toHaveTextContent("x /")
        await expect(editor.querySelector(".suggestion")).toBeNull()
        await expect(page.queryByRole("listbox")).toBeNull()
    },
})

export const SlashEscape = meta.story({
    name: "Slash escape",
    args: { value: "" },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const page = within(document.body)
        await userEvent.type(editor, "/")
        await page.findByRole("listbox", { name: "Insert block" })

        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(page.queryByRole("listbox")).toBeNull())
        await expect(editor).not.toHaveAttribute("aria-controls")
        await userEvent.keyboard("nu")
        await expect(editor.querySelector(".suggestion")).toBeNull()

        await userEvent.keyboard(" /")
        await expect(await page.findByRole("listbox", { name: "Insert block" })).toBeVisible()
    },
})

export const SlashReadOnly = meta.story({
    name: "Slash read only",
    args: { editable: false, value: "Read only text" },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(editor, "/")
        await expect(editor.textContent).toBe("Read only text")
        await expect(editor.querySelector(".suggestion")).toBeNull()
        await expect(within(document.body).queryByRole("listbox")).toBeNull()
    },
})

export const References = meta.story({
    args: { value: REFERENCED, references: REFERENCES, renderReference: renderByName },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await waitFor(() => expect(canvas.getByText("@Mira Chen")).toBeVisible())
        await expect(canvas.getByText("Card payments fail on retry")).toBeVisible()
        await expect(canvas.getByRole("img", { name: "Missing" })).toBeVisible()

        await userEvent.type(editor, "x{Backspace}")
        await userEvent.tab()
        await expect(args.onCommit).toHaveBeenCalledWith(REFERENCED)
    },
})

export const ReferenceMention = meta.story({
    name: "Reference mention",
    args: { value: "", references: REFERENCES, renderReference: renderByName },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const page = within(document.body)
        await userEvent.type(editor, "@mi")
        const menu = await page.findByRole("listbox", { name: "Mention someone" })
        await waitFor(() => expect(within(menu).getAllByRole("option")).toHaveLength(2))

        await userEvent.keyboard("{Enter}hi")
        await waitFor(() => expect(canvas.getByText("@Mira Chen")).toBeVisible())
        await waitFor(() => expect(page.queryByRole("listbox")).toBeNull())

        await userEvent.tab()
        await expect(args.onCommit).toHaveBeenCalledWith("[[user:u1]] hi")
    },
})

export const PageLinkTrigger = meta.story({
    name: "Page link trigger",
    args: { value: "", references: [PAGE_REFERENCE], renderReference: renderByName },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const page = within(document.body)
        await userEvent.type(editor, "[[[[run")
        const menu = await page.findByRole("listbox", { name: "Link a page" })
        await waitFor(() => expect(within(menu).getAllByRole("option")).toHaveLength(2))

        await userEvent.type(editor, " the")
        await waitFor(() => expect(within(menu).getAllByRole("option")).toHaveLength(1))
        await expect(within(menu).getByRole("option")).toHaveTextContent("Run the release checklist")

        await userEvent.keyboard("{Enter}")
        await waitFor(() => expect(canvas.getByText("Run the release checklist")).toBeVisible())
        await waitFor(() => expect(page.queryByRole("listbox")).toBeNull())

        await userEvent.tab()
        await expect(args.onCommit).toHaveBeenCalledWith("[[page:p1]] ")
    },
})

export const PageLinkUndo = meta.story({
    name: "Page link undo",
    args: { value: "", references: [PAGE_REFERENCE], renderReference: renderByName },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const page = within(document.body)
        await userEvent.type(editor, "[[[[run the")
        await page.findByRole("listbox", { name: "Link a page" })
        await userEvent.keyboard("{Enter}")
        await waitFor(() => expect(canvas.getByText("Run the release checklist")).toBeVisible())

        await userEvent.keyboard("{Control>}z{/Control}")
        await waitFor(() => expect(canvas.queryByText("Run the release checklist")).toBeNull())

        await userEvent.tab()
        await expect(args.onCommit).not.toHaveBeenCalledWith(expect.stringContaining("[[page:"))
    },
})

export const PageLinkTriggerDark = meta.story({
    ...PageLinkTrigger.input,
    name: "Page link trigger dark",
    globals: { theme: "dark" },
})

export const PageLinkTriggerMobile = meta.story({
    ...PageLinkTrigger.input,
    name: "Page link trigger mobile",
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const PageLinkNoMatch = meta.story({
    name: "Page link no match",
    args: { value: "", references: [PAGE_REFERENCE], renderReference: renderByName },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(editor, "[[[[zzz")
        await expect(await within(document.body).findByText("No matching pages")).toBeVisible()
    },
})

export const ReferenceAutolink = meta.story({
    name: "Reference autolink",
    args: { value: "", references: REFERENCES, renderReference: renderByName },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(editor, "PAY-1 hello ")
        await waitFor(() => expect(canvas.getByText("Card payments fail on retry")).toBeVisible())
        await expect(editor).toHaveTextContent("hello")
        await expect(editor.querySelectorAll("[data-slot=reference-chip]")).toHaveLength(1)

        await userEvent.type(editor, "PAY-1 {Backspace}and PAY-99.")
        await expect(editor.querySelectorAll("[data-slot=reference-chip]")).toHaveLength(1)
        await expect(editor).toHaveTextContent("hello PAY-1 and PAY-99.")

        await userEvent.tab()
        await expect(args.onCommit).toHaveBeenCalledWith("[[issue:i1]] hello PAY-1 and PAY-99.")
    },
})

export const ReferencesAfterMount = meta.story({
    name: "References after mount",
    args: { value: "", renderReference: renderByName },
    render: function Render(args) {
        const [references, setReferences] = useState<readonly ReferenceSource[]>()
        return (
            <div className="flex flex-col items-start gap-3">
                <Button variant="outline" onClick={() => setReferences(REFERENCES)}>
                    Turn on references
                </Button>
                <DocumentEditor {...args} references={references} />
            </div>
        )
    },
    play: async ({ canvas, userEvent }) => {
        await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(canvas.getByRole("button", { name: "Turn on references" }))
        await userEvent.type(await canvas.findByRole("textbox", { name: "Description" }), "@mi")
        await waitFor(() =>
            expect(within(document.body).getByRole("listbox", { name: "Mention someone" })).toBeVisible(),
        )
    },
})

export const ReferencesInCode = meta.story({
    name: "References in code",
    args: {
        value: "Inline `[[user:u1]]` stays text.\n\n```\n[[issue:i1]]\n```",
        references: REFERENCES,
        renderReference: renderByName,
    },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await expect(editor.querySelector("p code")).toHaveTextContent("[[user:u1]]")
        await expect(editor.querySelector("pre")).toHaveTextContent("[[issue:i1]]")
        await expect(editor.querySelector("[data-slot=reference-chip]")).toBeNull()

        await userEvent.type(editor, " PAY-1 @mi")
        await expect(editor.querySelector("pre")).toHaveTextContent("[[issue:i1]] PAY-1 @mi")
        await expect(editor.querySelector("[data-slot=reference-chip]")).toBeNull()
        await expect(within(document.body).queryByRole("listbox")).toBeNull()
    },
})

export const ReferenceRendererSwap = meta.story({
    name: "Reference renderer swap",
    args: { value: "Ask [[user:u1]] today", references: REFERENCES },
    render: function Render(args) {
        const [byHandle, setByHandle] = useState(false)
        return (
            <div className="flex flex-col items-start gap-3">
                <Button
                    variant="outline"
                    aria-pressed={byHandle}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setByHandle(!byHandle)}
                >
                    Show handles
                </Button>
                <DocumentEditor {...args} renderReference={byHandle ? renderByHandle : renderByName} />
            </div>
        )
    },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await waitFor(() => expect(canvas.getByText("@Mira Chen")).toBeVisible())
        await userEvent.type(editor, "!")

        await userEvent.click(canvas.getByRole("button", { name: "Show handles" }))
        await waitFor(() => expect(canvas.getByText("@mira")).toBeVisible())
        await expect(canvas.getByRole("textbox", { name: "Description" })).toBe(editor)
        await expect(editor).toHaveFocus()
        await expect(editor).toHaveTextContent("today!")
    },
})

export const HostileBody = meta.story({
    name: "Hostile body",
    render: function Render(args) {
        const [isOpen, setIsOpen] = useState(false)
        const editors = isOpen
            ? Object.entries(HOSTILE_BODIES).map(([name, body]) => (
                  <DocumentEditor key={name} {...args} value={body} aria-label={name} />
              ))
            : null
        return (
            <div className="flex flex-col gap-3">
                <Button variant="outline" className="self-start" onClick={() => setIsOpen(true)}>
                    Open bodies
                </Button>
                {editors}
            </div>
        )
    },
    play: async ({ args, canvasElement }) => {
        await expectHostileBodiesOpenReadOnly(canvasElement, args.onCommit)
    },
})

const blockStory = { args: { value: BLOCKS }, decorators: [withGutter] }

export const BlockHandleOnHover = meta.story({
    name: "Block handle on hover",
    ...blockStory,
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.hover(editor.querySelector("h2") as HTMLElement)
        // GIVEN hovering the second block, THEN its handle is named for the block type
        // AC5 the handle has the accessible name "<Block> actions"
        const handle = await canvas.findByRole("button", { name: "Heading actions" })
        const heading = (editor.querySelector("h2") as HTMLElement).getBoundingClientRect()
        await waitFor(() => expect(handle.getBoundingClientRect().top).toBeGreaterThanOrEqual(heading.top - 2))
        await expect(handle.getBoundingClientRect().right).toBeLessThanOrEqual(editor.getBoundingClientRect().left)
    },
})

export const BlockMenuOpen = meta.story({
    name: "Block menu open",
    ...blockStory,
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.hover(editor.querySelector("h2") as HTMLElement)
        await userEvent.click(await canvas.findByRole("button", { name: "Heading actions" }))
        // AC1 the handle opens Turn into…, Duplicate, Move up, Move down and Delete block
        const menu = within(document.body)
        await menu.findByRole("menuitem", { name: "Turn into…" })
        for (const name of ["Duplicate", "Move up", "Move down", "Delete block"]) {
            await expect(menu.getByRole("menuitem", { name })).toBeInTheDocument()
        }
    },
})

export const BlockMoveDown = meta.story({
    name: "Block move down",
    ...blockStory,
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.hover(editor.querySelector("p") as HTMLElement)
        await userEvent.click(await canvas.findByRole("button", { name: "Paragraph actions" }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Move down" }))
        // AC2 Move down swaps the block with the next one and commits
        await expect(blockTexts(editor)).toEqual(["Second heading", "First paragraph", "Third paragraph"])
        await expect(args.onCommit).toHaveBeenCalledWith("## Second heading\n\nFirst paragraph\n\nThird paragraph")
    },
})

export const BlockTurnInto = meta.story({
    name: "Block turn into",
    ...blockStory,
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.hover(editor.querySelector("p") as HTMLElement)
        await userEvent.click(await canvas.findByRole("button", { name: "Paragraph actions" }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Turn into…" }))
        const quote = await within(document.body).findByRole("menuitem", { name: "Quote" })
        await waitFor(() => expect(quote).toBeVisible())
        quote.click()
        await expect(editor.querySelector("blockquote")).toHaveTextContent("First paragraph")
    },
})

export const BlockDrag = meta.story({
    name: "Block drag",
    ...blockStory,
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const original = blockTexts(editor)
        await userEvent.hover(editor.querySelector("p") as HTMLElement)
        const handle = await canvas.findByRole("button", { name: "Paragraph actions" })
        const dataTransfer = new DataTransfer()
        handle.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }))
        const last = (editor.lastElementChild as HTMLElement).getBoundingClientRect()
        editor.dispatchEvent(
            new DragEvent("drop", {
                bubbles: true,
                cancelable: true,
                dataTransfer,
                clientX: last.left + 4,
                clientY: last.bottom - 2,
            }),
        )
        await waitFor(() =>
            expect(blockTexts(editor)).toEqual(["Second heading", "First paragraph", "Third paragraph"]),
        )

        // AC3 dragging moves the block in one undo step
        await userEvent.keyboard("{Control>}z{/Control}")
        await expect(blockTexts(editor)).toEqual(original)
    },
})

export const BlockHandleAfterDrag = meta.story({
    name: "Block handle after drag",
    ...blockStory,
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.hover(editor.querySelector("p") as HTMLElement)
        const handle = await canvas.findByRole("button", { name: "Paragraph actions" })
        const dataTransfer = new DataTransfer()
        await userEvent.pointer({ keys: "[MouseLeft>]", target: handle })
        await waitFor(() => expect(handle).toHaveAttribute("aria-expanded", "true"))
        handle.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }))
        const last = (editor.lastElementChild as HTMLElement).getBoundingClientRect()
        editor.dispatchEvent(
            new DragEvent("drop", {
                bubbles: true,
                cancelable: true,
                dataTransfer,
                clientX: last.left + 4,
                clientY: last.bottom - 2,
            }),
        )
        handle.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer }))
        await waitFor(() => expect(blockTexts(editor)[0]).toBe("Second heading"))
        await waitFor(() => expect(handle).toHaveAttribute("aria-expanded", "false"))

        await userEvent.unhover(editor)
        await userEvent.hover(editor.querySelector("p") as HTMLElement)
        await canvas.findByRole("button", { name: "Paragraph actions" })
    },
})

export const BlockHandleFollowsCaret = meta.story({
    name: "Block handle follows caret",
    ...blockStory,
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor.querySelector("h2") as HTMLElement)
        await canvas.findByRole("button", { name: "Heading actions" })
        await userEvent.click(editor.querySelector("p:last-of-type") as HTMLElement)
        await canvas.findByRole("button", { name: "Paragraph actions" })
    },
})

export const BlockHandleKeyboard = meta.story({
    name: "Block handle keyboard",
    ...blockStory,
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor.querySelector("h2") as HTMLElement)
        await userEvent.keyboard("{Control>}{Alt>}m{/Alt}{/Control}")
        const handle = await canvas.findByRole("button", { name: "Heading actions" })
        await waitFor(() => expect(handle).toHaveFocus())
        await userEvent.keyboard("{Enter}")
        await within(document.body).findByRole("menuitem", { name: "Duplicate" })
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(handle).toHaveFocus())
        await userEvent.keyboard(" ")
        await within(document.body).findByRole("menuitem", { name: "Duplicate" })
    },
})

const HEADINGS = "# Release plan\n\n## Ship it\n\nText\n\n## Ship it\n\nMore text"

export const HeadingsGetUniqueIds = meta.story({
    args: { value: HEADINGS },
    play: async ({ canvas }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await waitFor(() =>
            expect([...editor.querySelectorAll("h1, h2")].map((heading) => heading.id)).toEqual([
                "release-plan",
                "ship-it",
                "ship-it-2",
            ]),
        )
    },
})

export const HeadingIdFollowsTheText = meta.story({
    args: { value: HEADINGS },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const heading = editor.querySelector("h1") as HTMLElement
        await userEvent.click(heading)
        getSelection()?.selectAllChildren(heading)
        getSelection()?.collapseToEnd()
        await userEvent.keyboard(" v2")
        await waitFor(() => expect(editor.querySelector("h1")).toHaveAttribute("id", "release-plan-v2"))
    },
})

export const HashScrollsToHeading = meta.story({
    args: { value: `${"Filler paragraph\n\n".repeat(60)}## Last section\n\nEnd` },
    beforeEach: () => {
        history.replaceState(null, "", "#last-section")
        return () => history.replaceState(null, "", location.pathname + location.search)
    },
    play: async ({ canvas }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const heading = editor.querySelector("#last-section") as HTMLElement
        await waitFor(() => expect(heading.getBoundingClientRect().top).toBeLessThan(window.innerHeight))
    },
})

export const HeadingCopyLink = meta.story({
    ...blockStory,
    beforeEach: () => {
        const writeText = spyOn(navigator.clipboard, "writeText").mockResolvedValue()
        return () => writeText.mockRestore()
    },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.hover(editor.querySelector("h2") as HTMLElement)
        await userEvent.click(await canvas.findByRole("button", { name: "Heading actions" }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Copy link" }))
        await expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
            `${location.origin}${location.pathname}${location.search}#second-heading`,
        )
    },
})

export const ParagraphHasNoCopyLink = meta.story({
    ...blockStory,
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.hover(editor.querySelector("p") as HTMLElement)
        await userEvent.click(await canvas.findByRole("button", { name: "Paragraph actions" }))
        await within(document.body).findByRole("menuitem", { name: "Duplicate" })
        await expect(within(document.body).queryByRole("menuitem", { name: "Copy link" })).toBeNull()
    },
})

export const AddBlockBelow = meta.story({
    ...blockStory,
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.hover(editor.querySelector("p") as HTMLElement)
        const add = await canvas.findByRole("button", { name: "Add block below" })
        const grip = await canvas.findByRole("button", { name: "Paragraph actions" })
        await expect(add.getBoundingClientRect().right).toBeLessThanOrEqual(grip.getBoundingClientRect().left)
        await expect(add.getBoundingClientRect().left).toBeGreaterThanOrEqual(editor.getBoundingClientRect().left - 40)
        await userEvent.click(add)
        await waitFor(() =>
            expect(blockTexts(editor)).toEqual(["First paragraph", "/", "Second heading", "Third paragraph"]),
        )
        await expect(await within(document.body).findByRole("listbox", { name: "Insert block" })).toBeVisible()
    },
})

export const AddBlockBelowPicksABlock = meta.story({
    ...blockStory,
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.hover(editor.querySelector("h2") as HTMLElement)
        await canvas.findByRole("button", { name: "Heading actions" })
        await userEvent.click(await canvas.findByRole("button", { name: "Add block below" }))
        await userEvent.click(await within(document.body).findByRole("option", { name: /Quote/ }))
        await expect(editor.querySelector("blockquote")).toBeInTheDocument()
        await expect(blockTexts(editor)).toEqual(["First paragraph", "Second heading", "", "Third paragraph"])
    },
})

export const AddBlockBelowNotTabbable = meta.story({
    ...blockStory,
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor.querySelector("p") as HTMLElement)
        await expect(await canvas.findByRole("button", { name: "Add block below" })).toHaveAttribute("tabindex", "-1")
    },
})

export const BlockHandleTouch = meta.story({
    name: "Block handle touch",
    ...blockStory,
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas }) => {
        await canvas.findByRole("button", { name: "Paragraph actions" })
    },
})

export const HandlesOff = meta.story({
    name: "Handles off",
    args: { value: BLOCKS, handles: false },
    decorators: [withGutter],
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.hover(editor.querySelector("p") as HTMLElement)
        // AC4 handles={false} renders no handle
        await expect(canvas.queryByRole("button", { name: /actions$/ })).not.toBeInTheDocument()
    },
})

function UnmountedHandle() {
    const container = useRef<HTMLDivElement>(null)
    const [editor] = useState(() => new Editor({ element: null, extensions: [StarterKit], content: "<p>Text</p>" }))
    return (
        <div ref={container} data-testid="unmounted">
            <BlockHandle editor={editor} container={container} commit={() => undefined} />
        </div>
    )
}

export const HandleBeforeMount = meta.story({
    name: "Handle before mount",
    render: () => <UnmountedHandle />,
    play: async ({ canvas }) => {
        const failures: string[] = []
        const record = (event: ErrorEvent) => failures.push(event.message)
        window.addEventListener("error", record)
        const container = await canvas.findByTestId("unmounted")
        container.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }))
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
        window.removeEventListener("error", record)
        await expect(failures).toEqual([])
        await expect(canvas.queryByRole("button")).not.toBeInTheDocument()
    },
})

export const PerfTyping = meta.story({
    tags: ["perf", "!dev"],
    args: { value: PERF_CONTENT, references: REFERENCES, renderReference: renderByName },
    play: async ({ canvas }) => {
        await import("./editor-impl")
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        editor.focus()
        const p95 = await p95ToFrameReady({ run: () => document.execCommand("insertText", false, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

const CODE_LINE_COUNT = 200
const LIVE_CODE_LINE_COUNT = 33
const HIGHLIGHT_WAIT_MS = 5000

const fence = (language: string, code: string) => `\`\`\`${language}\n${code}\n\`\`\``

const TS_CODE = fence("ts", "export async function charge(id: string) {\n    return await retry(() => pay(id), 2)\n}")
const RUST_CODE = fence("rust", 'fn main() {\n    let retries: u32 = 2;\n    println!("retry {retries} times");\n}')
const LONG_LINE_CODE = fence("ts", `const url = "${"https://example.com/".repeat(12)}"`)
const codeLines = (count: number) =>
    fence(
        "ts",
        Array.from({ length: count }, (_, line) => `const value${line} = compute(${line}, "${line}")`).join("\n"),
    )
const BIG_CODE = codeLines(CODE_LINE_COUNT)
const LIVE_CODE = codeLines(LIVE_CODE_LINE_COUNT)

const hasColors = (editor: HTMLElement) =>
    [...CSS.highlights].some(
        ([name, highlight]) =>
            name.startsWith("code-") && [...highlight].some((range) => editor.contains(range.startContainer)),
    )

const highlighted = (editor: HTMLElement) =>
    waitFor(() => expect(hasColors(editor)).toBe(true), { timeout: HIGHLIGHT_WAIT_MS })

const codeStory = (markdown: string) => ({
    args: { value: markdown },
    play: async ({ canvas }: { canvas: ReturnType<typeof within> }) => {
        await highlighted(await canvas.findByRole("textbox", { name: "Description" }))
    },
})

const plainCodeStory = (markdown: string) => ({
    args: { value: markdown },
    play: async ({ canvas }: { canvas: ReturnType<typeof within> }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
        await expect(editor.querySelector("pre code")).toBeInTheDocument()
        await expect(hasColors(editor)).toBe(false)
    },
})

export const CodeTypescript = meta.story({ name: "Code typescript", ...codeStory(TS_CODE) })

export const CodeTypescriptDark = meta.story({
    ...CodeTypescript.input,
    name: "Code typescript dark",
    globals: { theme: "dark" },
})

export const CodeRust = meta.story({ name: "Code rust", ...codeStory(RUST_CODE) })

export const CodeRustDark = meta.story({ ...CodeRust.input, name: "Code rust dark", globals: { theme: "dark" } })

export const CodeUnknownLanguage = meta.story({
    name: "Code unknown language",
    ...plainCodeStory(fence("brainfuck", "+++[>++<-]")),
})

export const CodeNoLanguage = meta.story({ name: "Code no language", ...plainCodeStory(fence("", "plain text")) })

export const CodeLongLine = meta.story({
    name: "Code long line",
    args: { value: LONG_LINE_CODE },
    play: async ({ canvas, canvasElement }) => {
        await highlighted(await canvas.findByRole("textbox", { name: "Description" }))
        const code = canvasElement.querySelector("pre") as HTMLElement
        await expect(code.scrollWidth).toBeLessThanOrEqual(code.clientWidth)
    },
})

async function typeInCode(
    canvas: ReturnType<typeof within>,
    click: (element: HTMLElement) => Promise<void>,
    expectColors: (editor: HTMLElement) => unknown,
) {
    await import("./editor-impl")
    const editor = await canvas.findByRole("textbox", { name: "Description" })
    await highlighted(editor)
    await click(editor.querySelector("pre code") as HTMLElement)
    const p95 = await p95ToFrameReady({ run: () => document.execCommand("insertText", false, "a") })
    await expectColors(editor)
    await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
}

export const PerfCodeTyping = meta.story({
    tags: ["perf", "!dev"],
    args: { value: BIG_CODE },
    play: ({ canvas, userEvent }) => typeInCode(canvas, (element) => userEvent.click(element), highlighted),
})

export const PerfCodeTypingLive = meta.story({
    tags: ["perf", "!dev"],
    args: { value: LIVE_CODE },
    play: ({ canvas, userEvent }) =>
        typeInCode(
            canvas,
            (element) => userEvent.click(element),
            (editor) => expect(hasColors(editor)).toBe(true),
        ),
})

const filesOf = (...names: string[]) => {
    const transfer = new DataTransfer()
    for (const name of names) transfer.items.add(new File(["bytes"], name, { type: "image/png" }))
    return transfer
}

const pasteFiles = (editor: HTMLElement, transfer: DataTransfer) =>
    editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }))

const mediaArgs = () => ({
    value: "",
    resolveFile: resolveSampleFile,
    upload: fn(async () => ({ file_id: IMAGE_ID })),
})

export const Media = meta.story({
    args: { value: MEDIA_MARKDOWN, resolveFile: resolveSampleFile, onCommit: fn() },
    play: async ({ canvas }) => {
        await canvas.findByRole("img", { name: "mountains.svg" })
        await expect(await canvas.findByLabelText("standup.wav")).toHaveAttribute("controls")
        await expect(await canvas.findByRole("link", { name: "Download retry-report.pdf" })).toBeInTheDocument()
        await expect(await canvas.findByText("File unavailable")).toBeInTheDocument()
    },
})

export const MediaPaste = meta.story({
    name: "Media paste",
    args: mediaArgs(),
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor)
        pasteFiles(editor, filesOf("photo.png"))
        await canvas.findByRole("img", { name: "mountains.svg" })
        await expect(args.upload).toHaveBeenCalledOnce()
        await userEvent.tab()
        await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith(`![photo.png](file:${IMAGE_ID})`))
    },
})

export const MediaDrop = meta.story({
    name: "Media drop",
    args: mediaArgs(),
    play: async ({ args, canvas }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const dataTransfer = filesOf("one.png", "two.png")
        const { left, top } = editor.getBoundingClientRect()
        const init = { dataTransfer, clientX: left + 2, clientY: top + 2, bubbles: true, cancelable: true }
        editor.dispatchEvent(new DragEvent("drop", init))
        await waitFor(() => expect(args.upload).toHaveBeenCalledTimes(2))
        await waitFor(() => expect(canvas.getAllByRole("img", { name: "mountains.svg" })).toHaveLength(2))
    },
})

export const MediaSlashPicker = meta.story({
    name: "Media slash picker",
    args: mediaArgs(),
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor)
        await userEvent.keyboard("/")
        for (const name of ["Image", "Video", "Audio", "File"]) {
            await expect(await within(document.body).findByRole("option", { name })).toBeInTheDocument()
        }
    },
})

export const MediaWithoutUpload = meta.story({
    name: "Media without upload",
    args: { value: "", upload: undefined },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor)
        await userEvent.keyboard("/")
        await within(document.body).findByRole("option", { name: "Text" })
        await expect(within(document.body).queryByRole("option", { name: "Image" })).not.toBeInTheDocument()
    },
})

export const MediaUploadFails = meta.story({
    name: "Media upload fails",
    args: { ...mediaArgs(), upload: fn(async () => Promise.reject(new Error("offline"))) },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor)
        pasteFiles(editor, filesOf("photo.png"))
        await userEvent.click(await canvas.findByRole("button", { name: "Remove" }))
        await expect(canvas.queryByText("photo.png")).not.toBeInTheDocument()
    },
})

export const MediaBackspaceRemoves = meta.story({
    name: "Media backspace removes",
    args: { value: `![mountains.svg](file:${IMAGE_ID})`, resolveFile: resolveSampleFile },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await canvas.findByRole("img", { name: "mountains.svg" })
        editor.focus()
        await userEvent.keyboard("{Control>}a{/Control}{Backspace}")
        await waitFor(() => expect(editor.querySelector("img")).toBeNull())
    },
})

const CALLOUTS = `> [!NOTE]
> Retries are capped at **two** attempts.

> [!TIP]
> Run \`just deploy-dev\` for a dry run.

> [!WARNING]
> The second call has no token.

> [!CAUTION]
> Do not ship before the bank confirms.
>
> - not on Fridays`

const VIDEO_URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"

const pasteText = (editor: HTMLElement, text: string) => {
    const transfer = new DataTransfer()
    transfer.setData("text/plain", text)
    editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }))
}

export const Embed = meta.story({
    args: { value: `Before\n\n${VIDEO_URL}\n\nAfter`, onCommit: fn() },
    play: async ({ canvas, canvasElement }) => {
        await canvas.findByRole("link", { name: VIDEO_URL })
        await waitFor(() =>
            expect(canvasElement.querySelector("iframe")).toHaveAttribute(
                "src",
                "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
            ),
        )
    },
})

export const EmbedDark = meta.story({ ...Embed.input, name: "Embed dark", globals: { theme: "dark" } })

export const EmbedPaste = meta.story({
    name: "Embed paste",
    args: { value: "", onCommit: fn() },
    play: async ({ args, canvas, canvasElement, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor)
        pasteText(editor, VIDEO_URL)
        await canvas.findByRole("button", { name: "Keep as link" })
        await waitFor(() => expect(canvasElement.querySelector("iframe")).toBeInTheDocument())
        await userEvent.tab()
        await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith(VIDEO_URL), { timeout: COMMIT_WAIT_MS })
    },
})

export const PasteHostileMarkdown = meta.story({
    name: "Paste hostile markdown",
    args: { value: "", onCommit: fn() },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const body = HOSTILE_BODIES.strong
        await userEvent.click(editor)
        const started = performance.now()
        pasteText(editor, body)
        await waitFor(() => expect(editor).toHaveTextContent(body.trim()))
        await expect(performance.now() - started).toBeLessThan(HOSTILE_PASTE_BUDGET_MS)
        await expect(editor.querySelector("strong")).toBeNull()
    },
})

export const PasteFlushesEarlierEdits = meta.story({
    name: "Paste flushes earlier edits",
    args: { value: "", onCommit: fn() },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor)
        await userEvent.keyboard("typed")
        pasteText(editor, " pasted")
        await expect(args.onCommit).toHaveBeenCalledOnce()
        await expect(args.onCommit).toHaveBeenLastCalledWith("typed")
        await waitFor(() => expect(args.onCommit).toHaveBeenCalledTimes(2), { timeout: COMMIT_WAIT_MS })
        await expect(args.onCommit).toHaveBeenLastCalledWith("typed pasted")
    },
})

export const EmbedKeepAsLink = meta.story({
    name: "Embed keep as link",
    args: { value: "" },
    play: async ({ canvas, canvasElement, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor)
        pasteText(editor, VIDEO_URL)
        await userEvent.click(await canvas.findByRole("button", { name: "Keep as link" }))
        await waitFor(() => expect(canvasElement.querySelector("iframe")).not.toBeInTheDocument())
        await expect(editor.querySelector("a")).toHaveAttribute("href", VIDEO_URL)
        editor.focus()
        await userEvent.keyboard("{Control>}z{/Control}")
        await waitFor(() => expect(canvasElement.querySelector("iframe")).toBeInTheDocument())
        await waitFor(() => expect(canvas.queryByRole("button", { name: "Keep as link" })).not.toBeInTheDocument())
    },
})

export const EmbedPromptEndsOnTyping = meta.story({
    name: "Embed prompt ends on typing",
    args: { value: "" },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor)
        pasteText(editor, VIDEO_URL)
        await canvas.findByRole("button", { name: "Keep as link" })
        await userEvent.keyboard("more")
        await waitFor(() => expect(canvas.queryByRole("button", { name: "Keep as link" })).not.toBeInTheDocument())
    },
})

export const EmbedPasteOtherLinkStaysText = meta.story({
    name: "Embed paste other link stays text",
    args: { value: "", onCommit: fn() },
    play: async ({ canvas, canvasElement, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor)
        pasteText(editor, "https://example.com/watch?v=dQw4w9WgXcQ")
        await waitFor(() => expect(editor).toHaveTextContent("example.com"))
        await expect(canvasElement.querySelector("iframe")).not.toBeInTheDocument()
    },
})

export const SlashMenuWithSpace = meta.story({
    name: "Slash menu with space",
    args: { value: "" },
    play: async ({ canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(editor, "/heading 2")
        const menu = await within(document.body).findByRole("listbox", { name: "Insert block" })
        await within(menu).findByRole("option", { name: /Heading 2/ })
        await userEvent.keyboard("{Enter}")
        await userEvent.keyboard("Title")
        await waitFor(() => expect(editor.querySelector("h2")).toHaveTextContent("Title"))
    },
})

export const EmbedSlash = meta.story({
    name: "Embed slash",
    args: { value: "", onCommit: fn() },
    play: async ({ args, canvas, canvasElement, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(editor, "/embed")
        await userEvent.keyboard("{Enter}")
        const input = await canvas.findByRole("textbox", { name: "Embed URL" })
        await userEvent.type(input, "https://example.com/x{Enter}")
        await canvas.findByText("Not a supported link")
        await userEvent.clear(input)
        await userEvent.type(input, `${VIDEO_URL}{Enter}`)
        await waitFor(() => expect(canvasElement.querySelector("iframe")).toBeInTheDocument())
        editor.focus()
        await userEvent.tab()
        await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith(VIDEO_URL), { timeout: COMMIT_WAIT_MS })
    },
})

export const EmbedDeleteByToolbar = meta.story({
    name: "Embed delete by toolbar",
    args: { value: VIDEO_URL },
    play: async ({ canvas, canvasElement, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Delete embed" }))
        await waitFor(() => expect(canvasElement.querySelector("iframe")).not.toBeInTheDocument())
    },
})

const TOGGLES = `<details>
<summary>Why do saved cards fail?</summary>

The bank asks for a second check, and the retry has no token.

- first
- second
  - nested

</details>

<details>
<summary>Closed by default</summary>

Hidden body

</details>`

const CODE = '```rust\nfn main() {\n    println!("hi");\n}\n```\n\n```\nno language\n```'

export const Callouts = meta.story({
    args: { value: CALLOUTS },
    play: async ({ canvasElement }) => {
        await waitFor(() => expect(canvasElement.querySelectorAll("[data-slot=callout]")).toHaveLength(4))
        for (const kind of ["note", "tip", "warning", "caution"]) {
            await expect(canvasElement.querySelector(`[data-kind=${kind}] svg`)).toBeVisible()
        }
    },
})

export const CalloutsDark = meta.story({ ...Callouts.input, name: "Callouts dark", globals: { theme: "dark" } })

export const CalloutKindChange = meta.story({
    name: "Callout kind change",
    args: { value: "> [!NOTE]\n> Body" },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Callout type: Note" }))
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Warning" }))
        await waitFor(() => expect(canvas.getByRole("button", { name: "Callout type: Warning" })).toBeVisible())
        await userEvent.tab()
        await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith("> [!WARNING]\n> Body"), {
            timeout: COMMIT_WAIT_MS,
        })
    },
})

export const SlashInsertsCallout = meta.story({
    name: "Slash inserts callout",
    args: { value: "" },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(editor, "/callout")
        await userEvent.keyboard("{Enter}")
        await userEvent.keyboard("Heads up")
        await userEvent.tab()
        await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith("> [!NOTE]\n> Heads up"), {
            timeout: COMMIT_WAIT_MS,
        })
    },
})

export const Collapsibles = meta.story({
    args: { value: TOGGLES },
    play: async ({ canvas }) => {
        const [first] = await canvas.findAllByRole("button", { name: "Expand details content" })
        await expect(canvas.getByText("Hidden body")).not.toBeVisible()
        await expect(first).toBeVisible()
    },
})

export const CollapsiblesDark = meta.story({
    ...Collapsibles.input,
    name: "Collapsibles dark",
    globals: { theme: "dark" },
})

export const CollapsibleOpensByKeyboard = meta.story({
    name: "Collapsible opens by keyboard",
    args: { value: TOGGLES },
    play: async ({ canvas, userEvent }) => {
        const [button] = await canvas.findAllByRole("button", { name: "Expand details content" })
        button?.focus()
        await userEvent.keyboard("{Enter}")
        await waitFor(() => expect(canvas.getByText("nested")).toBeVisible())
        ;(await canvas.findAllByRole("button", { name: "Collapse details content" }))[0]?.focus()
        await userEvent.keyboard(" ")
        await waitFor(() => expect(canvas.getByText("nested")).not.toBeVisible())
    },
})

export const SlashInsertsCollapsible = meta.story({
    name: "Slash inserts collapsible",
    args: { value: "" },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(editor, "/collapsible")
        await userEvent.keyboard("{Enter}")
        await userEvent.keyboard("Why{Enter}Because")
        await userEvent.tab()
        await waitFor(
            () =>
                expect(args.onCommit).toHaveBeenCalledWith(
                    "<details>\n<summary>Why</summary>\n\nBecause\n\n</details>",
                ),
            { timeout: COMMIT_WAIT_MS },
        )
    },
})

export const CodeBlocks = meta.story({
    args: { value: CODE },
    play: async ({ canvas }) => {
        await expect((await canvas.findAllByRole("button", { name: "Copy code" }))[0]).toBeInTheDocument()
        await expect(canvas.getAllByRole("button", { name: /^Code language/ })[0]).toHaveTextContent("rust")
    },
})

export const CodeBlocksDark = meta.story({ ...CodeBlocks.input, name: "Code blocks dark", globals: { theme: "dark" } })

export const CodeLanguageMenuOpen = meta.story({
    name: "Code language menu open",
    args: { value: CODE },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click((await canvas.findAllByRole("button", { name: /^Code language/ }))[0] as HTMLElement)
        await expect(await within(document.body).findByRole("menuitem", { name: "python" })).toBeInTheDocument()
    },
})

export const CodeLanguageChange = meta.story({
    name: "Code language change",
    args: { value: CODE },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click((await canvas.findAllByRole("button", { name: /^Code language/ }))[0] as HTMLElement)
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "python" }))
        await expect(canvas.getAllByRole("button", { name: /^Code language/ })[0]).toHaveTextContent("python")
        await userEvent.tab()
        await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith(expect.stringContaining("```python\nfn main")), {
            timeout: COMMIT_WAIT_MS,
        })
    },
})

export const CodeCopied = meta.story({
    name: "Code copied",
    args: { value: CODE },
    play: async ({ canvas, canvasElement, userEvent }) => {
        const write = spyOn(navigator.clipboard, "writeText").mockResolvedValue()
        await userEvent.click((await canvas.findAllByRole("button", { name: "Copy code" }))[0] as HTMLElement)
        await expect(write).toHaveBeenCalledWith('fn main() {\n    println!("hi");\n}')
        await waitFor(() => expect(canvasElement.querySelector("[data-slot=code-toolbar] .lucide-check")).toBeVisible())
    },
})

const PERF_RICH_COUNT = 5

const PERF_RICH_CONTENT = `${PERF_CONTENT}\n\n${Array.from({ length: PERF_RICH_COUNT }, (_, index) => `${CALLOUTS}\n\n${TOGGLES}\n\n${CODE}\n\nParagraph ${index}`).join("\n\n")}`

export const PerfRichBlocksTyping = meta.story({
    tags: ["perf", "!dev"],
    args: { value: PERF_RICH_CONTENT },
    play: async ({ canvas, userEvent }) => {
        await import("./editor-impl")
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.click(editor.querySelector("[data-slot=callout] p") as HTMLElement)
        const p95 = await p95ToFrameReady({ run: () => document.execCommand("insertText", false, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

const TABLE_MARKDOWN = "| Name    | Count |\n| ------- | ----- |\n| retries | 2     |\n| ids     | 14    |"

export const Tables = meta.story({
    args: { value: TABLE_MARKDOWN },
    play: async ({ canvas }) => {
        await waitFor(() => expect(canvas.getByRole("columnheader", { name: "Name" })).toBeVisible())
        await expect(canvas.getAllByRole("row")).toHaveLength(3)
    },
})

export const TablesDark = meta.story({ ...Tables.input, name: "Tables dark", globals: { theme: "dark" } })

export const TableScrollsOnNarrowScreens = meta.story({
    name: "Table scrolls on narrow screens",
    args: {
        value: `| ${"Column | ".repeat(8)}\n| ${"--- | ".repeat(8)}\n| ${"A very long cell value | ".repeat(8)}`,
    },
    decorators: [(Story) => <div style={{ width: 375 }}>{Story()}</div>],
    play: async ({ canvasElement }) => {
        const wrapper = canvasElement.querySelector(".tableWrapper") as HTMLElement
        await waitFor(() => expect(wrapper.scrollWidth).toBeGreaterThan(wrapper.clientWidth))
    },
})

export const SlashInsertsTable = meta.story({
    name: "Slash inserts table",
    args: { value: "" },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(editor, "/table")
        await userEvent.keyboard("{Enter}")
        await expect(await canvas.findAllByRole("columnheader")).toHaveLength(3)
        await expect(canvas.getAllByRole("row")).toHaveLength(3)

        await userEvent.keyboard("A{Tab}B{Tab}C{Tab}x")
        await userEvent.tab()
        await waitFor(
            () => expect(args.onCommit).toHaveBeenCalledWith(expect.stringMatching(/\| A {3}\| B {3}\| C {3}\|/)),
            { timeout: COMMIT_WAIT_MS },
        )
        await expect(args.onCommit).toHaveBeenCalledWith(expect.stringMatching(/\| x {3}\|/))
    },
})

export const TableAddsRowByKeyboard = meta.story({
    name: "Table adds row by keyboard",
    args: { value: TABLE_MARKDOWN },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("cell", { name: "retries" }))
        await userEvent.keyboard("{Control>}{Alt>}m{/Alt}{/Control}")
        await userEvent.keyboard("{Enter}")
        await userEvent.click(await within(document.body).findByRole("menuitem", { name: "Add row below" }))
        await waitFor(() => expect(canvas.getAllByRole("row")).toHaveLength(4))
        await userEvent.tab()
        await waitFor(() => expect(args.onCommit).toHaveBeenCalledWith(expect.stringContaining("| ids ")), {
            timeout: COMMIT_WAIT_MS,
        })
    },
})
