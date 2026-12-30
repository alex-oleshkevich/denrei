import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ReferenceRow } from "./reference-row"

const onPreview = fn()
const onSummaryChange = fn()
const onRemove = fn()

const screenshot = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="224" height="160"><rect width="224" height="160" fill="#6366f1"/></svg>')}`

const meta = preview.meta({
    title: "Components/Reference row",
    tags: ["autodocs"],
    component: ReferenceRow,
    args: {
        name: "checkout-flow.png",
        kind: "image",
        url: screenshot,
        summary: "The checkout flow as designed",
        onPreview,
        onSummaryChange,
        onRemove,
    },
    decorators: [
        (Story) => (
            <ul className="mx-auto w-full max-w-xl p-4">
                <Story />
            </ul>
        ),
    ],
    beforeEach: () => {
        onPreview.mockClear()
        onSummaryChange.mockClear()
        onRemove.mockClear()
    },
})

export const Image = meta.story({})

export const ImageNameOpensPreview = meta.story({})

export const Link = meta.story({
    args: { name: "docs.stripe.com", kind: "link", url: "https://docs.stripe.com/payments", summary: "" },
})

export const UnsafeUrl = meta.story({
    args: { name: "docs", kind: "link", url: "javascript:alert(1)" },
})

export const Pdf = meta.story({ args: { name: "spec.pdf", kind: "pdf", url: "https://example.com/spec.pdf" } })

export const Video = meta.story({ args: { name: "repro.mp4", kind: "video", url: "https://example.com/repro.mp4" } })

export const Loading = meta.story({ args: { kind: "file", url: undefined, name: "export.csv" } })

export const LongContent = meta.story({
    args: {
        name: `${"quarterly-revenue-breakdown-".repeat(6)}.pdf`,
        kind: "pdf",
        summary: `${"Unbroken".repeat(30)} and then a long sentence about when this file matters to the person reading it.`,
    },
})

export const Renamable = meta.story({ args: { onNameChange: fn() } })

export const ReadOnly = meta.story({ args: { onSummaryChange: undefined, onRemove: undefined } })

export const MenuActions = meta.story({
    args: { url: "https://example.com/checkout-flow.png" },
})

export const EnterSavesTheSummary = meta.story({})

export const EscapeCancelsTheEdit = meta.story({})

export const PerfEditSummary = meta.story({
    tags: ["perf", "!dev"],
})
