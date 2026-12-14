import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useCallback, useState } from "react"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import type { CriterionStatus } from "@/commands/registry"
import { sampleCriteria } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { type CriterionData, IssueCriteria, type IssueCriteriaProps } from "./IssueCriteria"

const STORAGE_KEY = "denrei.issue.criteria"
const FULL_COUNT = 50
const LONG_TEXT_LENGTH = 500
const STATUS_CYCLE: CriterionStatus[] = ["open", "passed", "failed"]

const [first, second, third] = sampleCriteria as [CriterionData, CriterionData, CriterionData, CriterionData]
const fullCriteria: CriterionData[] = Array.from({ length: FULL_COUNT }, (_, index) => ({
    criterion_id: `full-${index}`,
    text: `${sampleCriteria[index % sampleCriteria.length]?.text} (${index + 1})`,
    status: STATUS_CYCLE[index % STATUS_CYCLE.length] ?? "open",
}))
const longCriterion: CriterionData = {
    criterion_id: "long",
    text: "Deprovisioned users lose every session within sixty seconds. ".repeat(10).slice(0, LONG_TEXT_LENGTH),
    status: "open",
}

function Stateful(args: IssueCriteriaProps) {
    const [criteria, setCriteria] = useState(args.criteria)
    const [isAdding, setAdding] = useState(args.isAdding)
    const [editingId, setEditingId] = useState(args.editingId)
    const { onAddingChange, onEditingChange, onAdd, onEdit, onMark } = args

    const handle = {
        addingChange: useCallback(
            (next: boolean) => {
                onAddingChange(next)
                setAdding(next)
            },
            [onAddingChange],
        ),
        editingChange: useCallback(
            (criterion_id: string | undefined) => {
                onEditingChange(criterion_id)
                setEditingId(criterion_id)
            },
            [onEditingChange],
        ),
        add: useCallback(
            (text: string) => {
                onAdd(text)
                setCriteria((current) => [...current, { criterion_id: crypto.randomUUID(), text, status: "open" }])
            },
            [onAdd],
        ),
        edit: useCallback(
            (criterion_id: string, text: string) => {
                onEdit(criterion_id, text)
                setCriteria((current) =>
                    current.map((item) => (item.criterion_id === criterion_id ? { ...item, text } : item)),
                )
            },
            [onEdit],
        ),
        mark: useCallback(
            (criterion_id: string, status: CriterionStatus) => {
                onMark(criterion_id, status)
                setCriteria((current) =>
                    current.map((item) => (item.criterion_id === criterion_id ? { ...item, status } : item)),
                )
            },
            [onMark],
        ),
        actions: useCallback(
            (criterion: CriterionData) => [
                {
                    id: "delete",
                    label: "Delete criterion",
                    movesFocus: true,
                    onSelect: () =>
                        setCriteria((current) =>
                            current.filter((item) => item.criterion_id !== criterion.criterion_id),
                        ),
                },
            ],
            [],
        ),
    }

    return (
        <IssueCriteria
            {...args}
            criteria={criteria}
            isAdding={isAdding}
            editingId={editingId}
            onAddingChange={handle.addingChange}
            onEditingChange={handle.editingChange}
            onAdd={handle.add}
            onEdit={handle.edit}
            onMark={handle.mark}
            getActions={handle.actions}
        />
    )
}

const meta = preview.meta({
    title: "Blocks/Issues/Acceptance criteria",
    component: IssueCriteria,
    args: {
        criteria: sampleCriteria,
        isAdding: false,
        onAddingChange: fn(),
        onEditingChange: fn(),
        onAdd: fn(),
        onEdit: fn(),
        onMark: fn(),
        onFocusChange: fn(),
        onRetry: fn(),
        getActions: () => [],
    },
    beforeEach: () => localStorage.removeItem(STORAGE_KEY),
    render: (args) => <Stateful {...args} />,
    decorators: [
        (Story) => (
            <div className="@container/panel mx-auto flex w-full max-w-3xl flex-col">
                <Story />
            </div>
        ),
    ],
})

const rowOf = (canvasElement: HTMLElement, criterion_id: string) =>
    canvasElement.querySelector<HTMLElement>(`[data-criterion-id="${criterion_id}"]`) as HTMLElement

export const Empty = meta.story({
    args: { criteria: [] },
    play: async ({ canvas, canvasElement, args, userEvent }) => {
        await expect(canvas.queryByRole("button", { name: /^Acceptance criteria/ })).toBeNull()
        await userEvent.click(canvas.getByRole("button", { name: "Add acceptance criteria" }))
        const input = canvas.getByRole("textbox", { name: "New criterion" })
        await expect(input).toHaveFocus()

        await userEvent.type(input, "  First  {Enter}")
        await expect(input).toHaveValue("")
        await userEvent.type(input, "Second{Enter}")
        await expect(args.onAdd).toHaveBeenNthCalledWith(1, "First")
        await expect(args.onAdd).toHaveBeenNthCalledWith(2, "Second")
        await expect(input).toHaveValue("")
        await expect(input).toHaveFocus()

        await userEvent.keyboard("{Escape}")
        await expect(args.onAddingChange).toHaveBeenLastCalledWith(false)
        await expect(canvas.queryByRole("textbox", { name: "New criterion" })).toBeNull()
        await expect(canvas.getByRole("button", { name: "Add criterion" })).toHaveFocus()
        await expect(canvasElement.querySelectorAll("[data-criterion-id]")).toHaveLength(2)
    },
})

export const AddingFirst = meta.story({
    args: { criteria: [], isAdding: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("textbox", { name: "New criterion" })).toHaveFocus()
    },
})

export const Adding = meta.story({
    args: { isAdding: true },
    play: async ({ canvas, canvasElement }) => {
        const input = canvas.getByRole("textbox", { name: "New criterion" })
        await expect(input).toHaveFocus()
        await expect(canvasElement.querySelectorAll("[data-criterion-id]")).toHaveLength(sampleCriteria.length)
    },
})

export const Mixed = meta.story({
    play: async ({ canvas, canvasElement, args, userEvent }) => {
        const open = within(rowOf(canvasElement, first.criterion_id))
        const passed = within(rowOf(canvasElement, second.criterion_id))
        await userEvent.click(open.getByRole("button", { name: "Mark passed" }))
        await expect(args.onMark).toHaveBeenLastCalledWith(first.criterion_id, "passed")
        await userEvent.click(passed.getByRole("button", { name: "Mark open" }))
        await expect(args.onMark).toHaveBeenLastCalledWith(second.criterion_id, "open")

        await userEvent.click(open.getByRole("button", { name: first.text }))
        await expect(args.onEditingChange).toHaveBeenLastCalledWith(first.criterion_id)
        await userEvent.clear(canvas.getByRole("textbox", { name: "Criterion text" }))
        await userEvent.keyboard("Changed text{Enter}")
        await expect(args.onEdit).toHaveBeenCalledWith(first.criterion_id, "Changed text")
        await expect(rowOf(canvasElement, first.criterion_id)).toHaveFocus()

        await userEvent.click(open.getByRole("button", { name: "Changed text" }))
        await userEvent.clear(canvas.getByRole("textbox", { name: "Criterion text" }))
        await userEvent.paste("one\ntwo")
        await expect(canvas.getByRole("textbox", { name: "Criterion text" })).toHaveValue("one two")
        await userEvent.keyboard("{Escape}")
        await expect(args.onEditingChange).toHaveBeenLastCalledWith(undefined)
        await expect(rowOf(canvasElement, first.criterion_id)).toHaveFocus()
        await expect(args.onEdit).toHaveBeenCalledTimes(1)
    },
})

export const MixedDark = meta.story({ globals: { theme: "dark" } })

export const AllPassed = meta.story({
    args: { criteria: sampleCriteria.map((criterion) => ({ ...criterion, status: "passed" })) },
    play: async ({ canvas }) => {
        await expect(canvas.getAllByRole("button", { name: "Mark open" })).toHaveLength(sampleCriteria.length)
    },
})

export const LongText = meta.story({
    args: { criteria: [longCriterion, second] },
    decorators: [
        (Story) => (
            <div className="w-[375px]">
                <Story />
            </div>
        ),
    ],
    play: async ({ canvasElement }) => {
        const row = rowOf(canvasElement, longCriterion.criterion_id)
        const glyph = row.querySelector("button") as HTMLElement
        await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
        await expect(row.clientHeight).toBeGreaterThan(glyph.clientHeight * 2)
        await expect(glyph.getBoundingClientRect().top).toBeLessThan(row.getBoundingClientRect().top + 28)
    },
})

export const Full = meta.story({ args: { criteria: fullCriteria } })

export const Editing = meta.story({
    args: { editingId: first.criterion_id },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("textbox", { name: "Criterion text" })).toHaveValue(first.text)
    },
})

export const Collapsed = meta.story({
    beforeEach: () => localStorage.setItem(STORAGE_KEY, "0"),
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Acceptance criteria" })).toHaveAttribute(
            "aria-expanded",
            "false",
        )
        await expect(canvas.queryByRole("group", { name: "Acceptance criteria" })).toBeNull()
    },
})

export const LoadError = meta.story({
    args: { criteria: [], isLoadingError: true },
    play: async ({ canvas, args, userEvent }) => {
        await expect(canvas.getByText("Could not load the acceptance criteria.")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Retry" }))
        await expect(args.onRetry).toHaveBeenCalled()
    },
})

export const FocusRules = meta.story({
    play: async ({ canvasElement, args }) => {
        const row = rowOf(canvasElement, second.criterion_id)
        row.focus()
        await expect(args.onFocusChange).toHaveBeenLastCalledWith(second.criterion_id)

        within(row).getByRole("button", { name: "Criterion actions" }).focus()
        await expect(args.onFocusChange).toHaveBeenLastCalledWith(undefined)

        row.focus()
        await expect(args.onFocusChange).toHaveBeenCalledTimes(3)

        const outside = document.body.appendChild(document.createElement("div"))
        outside.setAttribute("role", "dialog")
        outside.appendChild(document.createElement("button")).focus()
        await expect(args.onFocusChange).toHaveBeenCalledTimes(3)
        outside.remove()
    },
})

export const InDialog = meta.story({
    decorators: [
        (Story) => (
            <div role="dialog" aria-label="Peek">
                <Story />
                <button type="button">Other control</button>
            </div>
        ),
    ],
    play: async ({ canvas, canvasElement, args, userEvent }) => {
        rowOf(canvasElement, second.criterion_id).focus()
        await expect(args.onFocusChange).toHaveBeenLastCalledWith(second.criterion_id)
        await userEvent.click(canvas.getByRole("button", { name: "Other control" }))
        await expect(args.onFocusChange).toHaveBeenLastCalledWith(undefined)
    },
})

export const FocusAfterDelete = meta.story({
    args: { criteria: [first, second, third] },
    play: async ({ canvasElement, userEvent }) => {
        const deleteRow = async (criterion_id: string) => {
            const row = rowOf(canvasElement, criterion_id)
            row.focus()
            await userEvent.click(within(row).getByRole("button", { name: "Criterion actions" }))
            await userEvent.click(await screen.findByRole("menuitem", { name: "Delete criterion" }))
        }

        await deleteRow(second.criterion_id)
        await waitFor(() => expect(rowOf(canvasElement, third.criterion_id)).toHaveFocus())

        await deleteRow(third.criterion_id)
        await waitFor(() => expect(rowOf(canvasElement, first.criterion_id)).toHaveFocus())
    },
})

export const PerfMark = meta.story({
    tags: ["perf", "!dev"],
    args: { criteria: fullCriteria },
    play: async ({ canvasElement }) => {
        const glyph = () => rowOf(canvasElement, fullCriteria[0]?.criterion_id ?? "").querySelector("button") as Element
        await waitFor(() => expect(glyph()).toBeInTheDocument())
        const p95 = await p95ToFrameReady({ run: () => press(glyph()) })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
