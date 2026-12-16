import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { fn, spyOn } from "storybook/test"
import preview from "../.storybook/preview"
import { CommentEditor } from "./CommentEditor"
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

export const Default = meta.story({})

export const DefaultDark = meta.story({ ...Default.input, name: "Default dark", globals: { theme: "dark" } })

export const WithReferences = meta.story({
    name: "With references",
    args: { value: REFERENCED },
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

export const Submits = meta.story({})

export const BlurAfterTyping = meta.story({
    name: "Blur after typing",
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
})

export const TypedMarkdownLink = meta.story({
    name: "Typed markdown link",
})

export const TypedUnsafeLink = meta.story({
    name: "Typed unsafe link",
})

export const PickerEnter = meta.story({
    name: "Picker enter",
})

export const PickerEnterAtOnce = meta.story({
    name: "Picker enter at once",
})

export const ClearsAfterSend = meta.story({
    name: "Clears after send",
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
})

export const PerfTyping = meta.story({
    tags: ["perf", "!dev"],
    args: { value: PERF_CONTENT },
})
