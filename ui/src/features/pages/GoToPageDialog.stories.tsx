import {
    closeWithEscape,
    DIALOG_BUDGET_MS,
    INTERACTION_BUDGET_MS,
    p95ToFrameReady,
    press,
    typeInto,
} from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { GoToPageDialog, type GoToPageDialogProps } from "./GoToPageDialog"
import { LONG_PAGE_TITLE, manyPages, samplePage, samplePages } from "./pages-sample"

const SEARCH_LATENCY_MS = 100
const onSelect = fn()
const onQueryChange = fn()

function ControlledDialog({
    defaultOpen,
    ...props
}: Omit<GoToPageDialogProps, "open" | "onOpenChange"> & { defaultOpen: boolean }) {
    const [open, setOpen] = useState(defaultOpen)
    return (
        <>
            <button type="button" onClick={() => setOpen(true)}>
                Open dialog
            </button>
            <GoToPageDialog {...props} open={open} onOpenChange={setOpen} />
        </>
    )
}

const meta = preview.meta({
    component: GoToPageDialog,
    title: "Blocks/Pages/Go to page dialog",
    tags: ["autodocs"],
    args: { open: true, onOpenChange: fn(), pages: samplePages, onQueryChange, onSelect },
    render: ({ open: _open, onOpenChange: _onOpenChange, ...args }) => <ControlledDialog defaultOpen {...args} />,
    beforeEach: () => {
        onSelect.mockClear()
        onQueryChange.mockClear()
    },
})

export const Open = meta.story({
    play: async () => {
        await expect(await screen.findByRole("option", { name: /Release checklist/ })).toBeVisible()
    },
})

export const Empty = meta.story({
    args: { pages: [] },
    play: async () => {
        const empty = await screen.findByText("No pages found")
        await waitFor(() => expect(empty).toBeVisible())
    },
})

export const LongTitle = meta.story({
    args: { pages: [samplePage(1, { title: LONG_PAGE_TITLE, icon: "📦" }), samplePage(2, { title: "" })] },
})

export const Typing = meta.story({
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByRole("combobox"), "run")
        await expect(onQueryChange).toHaveBeenLastCalledWith("run")
    },
})

export const SelectWithEnter = meta.story({
    play: async ({ userEvent }) => {
        await waitFor(() => expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true"))
        await userEvent.type(await screen.findByRole("combobox"), "{Enter}")
        await expect(onSelect).toHaveBeenCalledWith(samplePages[0])
    },
})

function SearchingDialog() {
    const [query, setQuery] = useState("")
    const pages = samplePages.filter((page) => page.title.toLowerCase().includes(query.toLowerCase()))
    return (
        <ControlledDialog
            defaultOpen
            pages={pages}
            onQueryChange={(next) => setTimeout(() => setQuery(next), SEARCH_LATENCY_MS)}
            onSelect={onSelect}
        />
    )
}

export const SelectsFirstResultAfterSearch = meta.story({
    render: () => <SearchingDialog />,
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByRole("combobox"), "run")
        await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1))
        await waitFor(() => expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true"))
        await userEvent.keyboard("{Enter}")
        await expect(onSelect).toHaveBeenCalled()
    },
})

export const EscapeCloses = meta.story({
    play: async ({ userEvent }) => {
        await screen.findByRole("dialog")
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    args: { pages: manyPages.slice(0, 50) },
    render: ({ open: _open, onOpenChange: _onOpenChange, ...args }) => (
        <ControlledDialog defaultOpen={false} {...args} />
    ),
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Open dialog" })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[role=dialog]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(DIALOG_BUDGET_MS)
    },
})

export const PerfKeystroke = meta.story({
    tags: ["perf", "!dev"],
    args: { pages: manyPages.slice(0, 50) },
    play: async () => {
        const input = (await screen.findByRole("combobox")) as HTMLInputElement
        const p95 = await p95ToFrameReady({ run: () => typeInto(input, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
