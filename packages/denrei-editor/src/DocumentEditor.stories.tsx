import { Button } from "@denrei/kit/components/ui/button"
import { INTERACTION_BUDGET_MS, p95ToFrameReady } from "@denrei/kit/test/perf"
import { type ComponentType, useState } from "react"
import { expect, fn, waitFor, within } from "storybook/test"
import preview from "../.storybook/preview"
import { DocumentEditor } from "./DocumentEditor"
import { expectHostileBodiesOpenReadOnly } from "./test/hostile-bodies"
import { chipFor, HOSTILE_BODIES, REFERENCES, renderByName } from "./test/sample-data"
import type { ReferenceSource } from "./types"

const PERF_BLOCK_COUNT = 500
const PERF_REFERENCE_EVERY = 10
const COMMIT_WAIT_MS = 1500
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
        const last = within(menu).getByRole("option", { name: "Today’s date" })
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
        await expect(await canvas.findByText("@Mira Chen")).toBeVisible()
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
        await expect(await canvas.findByText("@Mira Chen")).toBeVisible()
        await waitFor(() => expect(page.queryByRole("listbox")).toBeNull())

        await userEvent.tab()
        await expect(args.onCommit).toHaveBeenCalledWith("[[user:u1]] hi")
    },
})

export const ReferenceAutolink = meta.story({
    name: "Reference autolink",
    args: { value: "", references: REFERENCES, renderReference: renderByName },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(editor, "PAY-1 hello ")
        await expect(await canvas.findByText("Card payments fail on retry")).toBeVisible()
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
        await expect(await within(document.body).findByRole("listbox", { name: "Mention someone" })).toBeVisible()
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
        await expect(await canvas.findByText("@Mira Chen")).toBeVisible()
        await userEvent.type(editor, "!")

        await userEvent.click(canvas.getByRole("button", { name: "Show handles" }))
        await expect(await canvas.findByText("@mira")).toBeVisible()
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

const pointerFailures: string[] = []

export const PointerBeforeMount = meta.story({
    name: "Pointer before mount",
    ...blockStory,
    beforeEach() {
        pointerFailures.length = 0
        const record = (event: ErrorEvent) => pointerFailures.push(event.message)
        window.addEventListener("error", record)
        const timer = window.setInterval(() => {
            document
                .querySelector("[data-slot=rich-editor]")
                ?.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }))
        }, 0)
        return () => {
            window.clearInterval(timer)
            window.removeEventListener("error", record)
        }
    },
    play: async ({ canvas }) => {
        await canvas.findByRole("textbox", { name: "Description" })
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
        await expect(pointerFailures).toEqual([])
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
