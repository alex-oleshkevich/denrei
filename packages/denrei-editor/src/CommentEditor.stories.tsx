import { Button } from "@denrei/kit/components/ui/button"
import { INTERACTION_BUDGET_MS, p95ToFrameReady } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, spyOn, waitFor, within } from "storybook/test"
import preview from "../.storybook/preview"
import { CommentEditor } from "./CommentEditor"
import { expectHostileBodiesOpenReadOnly } from "./test/hostile-bodies"
import { HOSTILE_BODIES, REFERENCES, renderByName } from "./test/sample-data"
import type { CommentEditorProps } from "./types"

const PERF_PARAGRAPH_COUNT = 20

const REFERENCED = "Agreed with [[user:u1]]. I moved the retry into **one** place, see [[issue:i1]]."

const PERF_CONTENT = Array.from(
    { length: PERF_PARAGRAPH_COUNT },
    (_, index) => `Point ${index + 1} for [[user:u1]] about [[issue:i1]], with **bold** text.`,
).join("\n\n")

function Composer(args: CommentEditorProps) {
    const [value, setValue] = useState(args.value)

    const handle = {
        change(markdown: string) {
            setValue(markdown)
            args.onChange(markdown)
        },
        submit(markdown: string) {
            args.onSubmit(markdown)
            setValue("")
        },
    }

    return (
        <div className="rounded-lg border border-line-secondary bg-panel px-3 py-2">
            <CommentEditor {...args} value={value} onChange={handle.change} onSubmit={handle.submit} />
        </div>
    )
}

const meta = preview.meta({
    component: CommentEditor,
    title: "Components/Comment editor",
    tags: ["autodocs"],
    args: {
        value: "",
        onChange: fn(),
        onSubmit: fn(),
        references: REFERENCES,
        renderReference: renderByName,
        placeholder: "Leave a comment…",
        "aria-label": "Comment",
    },
    render: (args) => <Composer {...args} />,
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        await expect(editor.querySelector("[data-placeholder='Leave a comment…']")).toBeInTheDocument()
        await expect(canvas.queryByRole("button", { name: /actions$/ })).not.toBeInTheDocument()
    },
})

export const DefaultDark = meta.story({ ...Default.input, name: "Default dark", globals: { theme: "dark" } })

export const WithReferences = meta.story({
    name: "With references",
    args: { value: REFERENCED },
    play: async ({ canvas }) => {
        await canvas.findByRole("textbox", { name: "Comment" })
        await waitFor(() => expect(canvas.getByText("@Mira Chen")).toBeVisible())
        await expect(canvas.getByText("Card payments fail on retry")).toBeVisible()
    },
})

export const WithReferencesDark = meta.story({
    ...WithReferences.input,
    name: "With references dark",
    globals: { theme: "dark" },
})

export const WithReferencesMobile = meta.story({
    ...WithReferences.input,
    name: "With references mobile",
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const Submits = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        await userEvent.type(editor, "First line{Shift>}{Enter}{/Shift}second line")
        await expect(args.onSubmit).not.toHaveBeenCalled()
        await expect(editor.querySelector("br")).toBeInTheDocument()

        await userEvent.keyboard("{Enter}")
        await expect(args.onSubmit).toHaveBeenCalledOnce()
        await expect(args.onSubmit).toHaveBeenCalledWith("First line  \nsecond line")
    },
})

export const BlurAfterTyping = meta.story({
    name: "Blur after typing",
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.type(await canvas.findByRole("textbox", { name: "Comment" }), "Hi")
        await expect(args.onChange).toHaveBeenCalledTimes(2)

        await userEvent.tab()
        await expect(args.onChange).toHaveBeenCalledTimes(2)
        await expect(args.onChange).toHaveBeenLastCalledWith("Hi")
    },
})

export const TouchEnter = meta.story({
    name: "Touch enter",
    beforeEach() {
        const original = window.matchMedia
        const matchMedia = spyOn(window, "matchMedia").mockImplementation((query) => {
            const list = original.call(window, query)
            return query === "(pointer: coarse)" ? Object.defineProperty(list, "matches", { value: true }) : list
        })
        return () => matchMedia.mockRestore()
    },
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        await userEvent.type(editor, "First line{Enter}second line")
        await expect(args.onSubmit).not.toHaveBeenCalled()
        await expect(editor.querySelectorAll("p")).toHaveLength(2)
        await expect(args.onChange).toHaveBeenLastCalledWith("First line\n\nsecond line")
    },
})

export const TypedMarkdownLink = meta.story({
    name: "Typed markdown link",
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        await userEvent.type(editor, "[[link](https://example.com){Enter}")
        await expect(args.onSubmit).toHaveBeenCalledWith("[link](https://example.com)")
    },
})

export const TypedUnsafeLink = meta.story({
    name: "Typed unsafe link",
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        await userEvent.type(editor, "[[x](javascript:alert(1)){Enter}")
        await expect(args.onSubmit).toHaveBeenCalledWith(String.raw`\[x\](javascript:alert(1))`)
    },
})

export const PickerEnter = meta.story({
    name: "Picker enter",
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        const page = within(document.body)
        await userEvent.type(editor, "Ask @mi")
        await page.findByRole("listbox", { name: "Mention someone" })

        await userEvent.keyboard("{Enter}")
        await waitFor(() => expect(canvas.getByText("@Mira Chen")).toBeVisible())
        await waitFor(() => expect(page.queryByRole("listbox")).toBeNull())
        await expect(args.onSubmit).not.toHaveBeenCalled()

        await userEvent.keyboard("thanks{Enter}")
        await expect(args.onSubmit).toHaveBeenCalledWith("Ask [[user:u1]] thanks")
    },
})

export const PickerEnterAtOnce = meta.story({
    name: "Picker enter at once",
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        await userEvent.type(editor, "Ask @mi{Enter}")
        await expect(args.onSubmit).not.toHaveBeenCalled()
    },
})

export const ClearsAfterSend = meta.story({
    name: "Clears after send",
    play: async ({ args, canvas, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        await userEvent.type(editor, "Looks good{Enter}")
        await expect(args.onSubmit).toHaveBeenCalledWith("Looks good")

        await waitFor(() => expect(editor).toHaveTextContent(""))
        await expect(editor.querySelector("[data-placeholder='Leave a comment…']")).toBeInTheDocument()
        await expect(editor).toHaveFocus()

        await userEvent.keyboard("Next{Enter}")
        await expect(args.onSubmit).toHaveBeenLastCalledWith("Next")
    },
})

export const HostileBody = meta.story({
    name: "Hostile body",
    render: function Render(args) {
        const [isOpen, setIsOpen] = useState(false)
        const editors = isOpen
            ? Object.entries(HOSTILE_BODIES).map(([name, body]) => (
                  <CommentEditor key={name} {...args} value={body} aria-label={name} />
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
        await expectHostileBodiesOpenReadOnly(canvasElement, args.onChange)
    },
})

export const PerfTyping = meta.story({
    tags: ["perf", "!dev"],
    args: { value: PERF_CONTENT },
    play: async ({ canvas }) => {
        const editor = await canvas.findByRole("textbox", { name: "Comment" })
        editor.focus()
        const p95 = await p95ToFrameReady({ run: () => document.execCommand("insertText", false, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
