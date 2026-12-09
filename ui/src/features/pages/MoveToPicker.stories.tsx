import { Button } from "@denrei/kit/components/ui/button"
import { closeWithEscape, OVERLAY_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { MoveToPicker, type MoveToPickerProps } from "./MoveToPicker"
import { sampleHomes } from "./pages-sample"

const sampleMoveTargets = [
    { page_id: "01900000-0000-7000-8000-000000000021", title: "Mobile handbook" },
    { page_id: "01900000-0000-7000-8000-000000000025", title: "SSO runbook", path: "Mobile handbook › SSO rollout" },
]

function Stateful(args: MoveToPickerProps) {
    const [value, setValue] = useState(args.value)
    return (
        <MoveToPicker
            {...args}
            value={value}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Button variant="outline">Move to…</Button>
        </MoveToPicker>
    )
}

const meta = preview.meta({
    title: "Blocks/Pages/MoveToPicker",
    component: MoveToPicker,
    args: { homes: sampleHomes, value: "p1", onChange: fn(), children: <button type="button">Move to…</button> },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await expect(await screen.findByRole("option", { name: "Wiki" })).toBeInTheDocument()
        await expect(screen.getByRole("option", { name: "Mobile app Selected" })).toBeInTheDocument()
    },
})

export const MoveToWiki = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await userEvent.click(await screen.findByRole("option", { name: "Wiki" }))
        await expect(args.onChange).toHaveBeenCalledWith(null)
    },
})

export const MoveToProject = meta.story({
    args: { value: null },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await userEvent.click(await screen.findByRole("option", { name: "Payments" }))
        await expect(args.onChange).toHaveBeenCalledWith("p2")
    },
})

export const CurrentHomeSendsNothing = meta.story({
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await userEvent.click(await screen.findByRole("option", { name: /Mobile app/ }))
        await expect(args.onChange).not.toHaveBeenCalled()
    },
})

export const SubpageMarksItsParent = meta.story({
    args: { pages: sampleMoveTargets, parent_id: sampleMoveTargets[1]?.page_id, onChangeParent: fn() },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await expect(await screen.findByRole("option", { name: "Mobile app" })).toBeInTheDocument()
        await expect(screen.getByRole("option", { name: /SSO runbook.*Selected/ })).toBeInTheDocument()
        await userEvent.click(screen.getByRole("option", { name: /SSO runbook/ }))
        await expect(args.onChangeParent).not.toHaveBeenCalled()
    },
})

export const SubpageMovesToItsHome = meta.story({
    args: { pages: sampleMoveTargets, parent_id: sampleMoveTargets[1]?.page_id },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await userEvent.click(await screen.findByRole("option", { name: "Mobile app" }))
        await expect(args.onChange).toHaveBeenCalledWith("p1")
    },
})

export const UnderAPage = meta.story({
    args: { pages: sampleMoveTargets, onChangeParent: fn() },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await expect(await screen.findByText("Mobile handbook › SSO rollout")).toBeInTheDocument()
        await userEvent.click(screen.getByRole("option", { name: /SSO runbook/ }))
        await expect(args.onChangeParent).toHaveBeenCalledWith(sampleMoveTargets[1]?.page_id)
    },
})

export const LongTitleAndPath = meta.story({
    args: {
        pages: [
            {
                page_id: "01900000-0000-7000-8000-000000000031",
                title: "Quarterly mobile release readiness and rollback checklist",
                path: "Mobile handbook › Engineering practices and on-call policy › Release management",
            },
        ],
    },
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        const title = await screen.findByText(/Quarterly mobile release readiness/)
        await expect(title).toBeVisible()
        await expect(title).toHaveClass("line-clamp-2")
        await expect(title).not.toHaveClass("truncate")
    },
})

export const NoMatch = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await userEvent.type(await screen.findByPlaceholderText("Move to…"), "zzz")
        await waitFor(() => expect(screen.getByText("No homes found")).toBeVisible())
    },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Move to…" })
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape("[data-slot=popover-content]"),
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const Dark = meta.story({
    globals: { theme: "dark" },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Move to…" }))
        await expect(await screen.findByRole("option", { name: "Wiki" })).toBeInTheDocument()
    },
})
