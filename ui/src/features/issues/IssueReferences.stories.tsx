import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import preview from "../../../.storybook/preview"
import { IssueReferences } from "./IssueReferences"
import type { ReferenceItem } from "./references-data"

const STORAGE_KEY = "denrei.issue.references"
const AUTHOR = "01900000-0000-7000-8000-0000000000a1"

const picture = (fill: string) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="${fill}"/></svg>`)}`

const item = (reference_id: string, fields: Partial<ReferenceItem>): ReferenceItem => ({
    reference_id,
    file_id: null,
    url: null,
    name: "file",
    kind: "file",
    summary: "",
    added_by: AUTHOR,
    href: undefined,
    ...fields,
})

const items: ReferenceItem[] = [
    item("r1", {
        file_id: "f1",
        name: "checkout-flow.png",
        kind: "image",
        summary: "The checkout flow as designed",
        href: picture("#6366f1"),
    }),
    item("r2", {
        file_id: "f2",
        name: "error-state.png",
        kind: "image",
        summary: "What the customer sees",
        href: picture("#e5484d"),
    }),
    item("r3", {
        url: "https://docs.stripe.com/payments",
        name: "docs.stripe.com",
        kind: "link",
        href: "https://docs.stripe.com/payments",
    }),
    item("r4", {
        file_id: "f4",
        name: "spec.pdf",
        kind: "pdf",
        summary: "Payment spec v3",
        href: "https://example.com/spec.pdf",
    }),
]

const meta = preview.meta({
    title: "Blocks/Issues/References",
    component: IssueReferences,
    args: {
        items,
        onPick: fn(),
        onDropFiles: fn(),
        onAddLink: fn(),
        onSummaryChange: fn(),
        onRemove: fn(),
    },
    beforeEach: () => localStorage.removeItem(STORAGE_KEY),
    decorators: [
        (Story) => (
            <div className="@container/panel mx-auto flex w-full max-w-3xl flex-col p-4">
                <Story />
            </div>
        ),
    ],
})

export const WithReferences = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "References" })).toHaveAttribute("aria-expanded", "true")
        await expect(within(canvas.getByRole("list", { name: "References" })).getAllByRole("listitem")).toHaveLength(4)
        await expect(canvas.queryByText(/^\d+$/)).toBeNull()
    },
})

// GIVEN no references
// THEN only the add affordance shows
export const Empty = meta.story({
    args: { items: [] },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("list")).toBeNull()
        await expect(canvas.queryByRole("button", { name: "References" })).toBeNull()
        await expect(canvas.getAllByRole("button")).toHaveLength(1)
        await expect(canvas.getByRole("button", { name: "Add link or file" })).toBeVisible()
    },
})

export const UploadFromTheMenu = meta.story({
    args: { items: [] },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Add link or file" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Upload file" }))
        await expect(args.onPick).toHaveBeenCalledOnce()
    },
})

export const AddLink = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.hover(canvas.getByRole("button", { name: "References" }))
        await userEvent.click(canvas.getByRole("button", { name: "Add link or file" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Add link" }))
        await userEvent.type(await screen.findByLabelText("Address"), "https://example.com/guide{Enter}")
        await waitFor(() =>
            expect(args.onAddLink).toHaveBeenCalledWith({ url: "https://example.com/guide", name: "example.com" }),
        )
    },
})

export const DroppedFilesAreHanded = meta.story({
    args: { items: [] },
    play: async ({ canvas, args }) => {
        const file = new File(["x"], "notes.txt", { type: "text/plain" })
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(file)
        const target = canvas.getByRole("button", { name: "Add link or file" })
        target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }))
        await waitFor(() => expect(args.onDropFiles).toHaveBeenCalledWith([file]))
    },
})

export const ImageOpensTheLightbox = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Preview error-state.png" }))
        const dialog = await screen.findByRole("dialog", { name: "error-state.png" })
        await waitFor(() => expect(within(dialog).getByText("2 / 2")).toBeVisible())
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    },
})

export const RemoveCallsBack = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for spec.pdf" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Remove" }))
        await expect(args.onRemove).toHaveBeenCalledWith(expect.objectContaining({ reference_id: "r4" }))
    },
})

export const LongContent = meta.story({
    args: {
        items: [
            item("long", {
                file_id: "f",
                name: `${"quarterly-revenue-breakdown-".repeat(6)}.pdf`,
                kind: "pdf",
                summary: `${"Unbroken".repeat(30)} then a long sentence about when this file matters to the reader.`,
                href: "https://example.com/long.pdf",
            }),
        ],
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({
    decorators: [
        (Story) => (
            <div className="@container/panel w-[375px]">
                <Story />
            </div>
        ),
    ],
})

export const PerfOpenAddMenu = meta.story({
    tags: ["perf", "!dev"],
    args: { items: [] },
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Add link or file" })
        const p95 = await p95ToFrameReady({
            prepare: () => {
                if (trigger.getAttribute("aria-expanded") === "true") press(trigger)
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
