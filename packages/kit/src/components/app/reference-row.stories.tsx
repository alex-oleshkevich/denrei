import { expect, fn, screen, waitFor, within } from "storybook/test"
import preview from "../../../.storybook/preview"
import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "../../test/perf"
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

export const Image = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Preview checkout-flow.png" }))
        await expect(onPreview).toHaveBeenCalledOnce()
    },
})

export const ImageNameOpensPreview = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "checkout-flow.png" }))
        await expect(onPreview).toHaveBeenCalledOnce()
    },
})

export const Link = meta.story({
    args: { name: "docs.stripe.com", kind: "link", url: "https://docs.stripe.com/payments", summary: "" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("link", { name: "Open docs.stripe.com" })).toHaveAttribute(
            "href",
            "https://docs.stripe.com/payments",
        )
        await expect(canvas.getByRole("button", { name: "Add a summary" })).toBeVisible()
    },
})

export const UnsafeUrl = meta.story({
    args: { name: "docs", kind: "link", url: "javascript:alert(1)" },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("link")).toBeNull()
    },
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

export const MenuActions = meta.story({
    args: { url: "https://example.com/checkout-flow.png" },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for checkout-flow.png" }))
        const menu = within(await screen.findByRole("menu"))
        await expect(menu.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
            "Preview",
            "Download",
            "Remove",
        ])
        await userEvent.click(menu.getByRole("menuitem", { name: "Remove" }))
        await expect(onRemove).toHaveBeenCalledOnce()
    },
})

export const EnterSavesTheSummary = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "The checkout flow as designed" }))
        const field = canvas.getByRole("textbox", { name: "Summary of checkout-flow.png" })
        await userEvent.clear(field)
        await userEvent.type(field, "Final design{Enter}")
        await expect(onSummaryChange).toHaveBeenCalledWith("Final design")
        await expect(canvas.queryByRole("textbox")).toBeNull()
    },
})

export const EscapeCancelsTheEdit = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "The checkout flow as designed" }))
        await userEvent.type(canvas.getByRole("textbox", { name: "Summary of checkout-flow.png" }), "Dropped{Escape}")
        await waitFor(() => expect(canvas.queryByRole("textbox")).toBeNull())
        await expect(onSummaryChange).not.toHaveBeenCalled()
        await expect(canvas.getByRole("button", { name: "The checkout flow as designed" })).toBeVisible()
    },
})

export const PerfEditSummary = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        await canvas.findByRole("button", { name: "The checkout flow as designed" })
        const p95 = await p95ToFrameReady({
            prepare: () => {
                canvas.queryByRole("textbox")?.blur()
            },
            run: () => press(canvas.getByRole("button", { name: "The checkout flow as designed" })),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
