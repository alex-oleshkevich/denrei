import { useCallback, useState } from "react"
import { fn } from "storybook/test"
import type { CriterionStatus } from "@/commands/registry"
import { sampleCriteria } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { type CriterionData, IssueCriteria, type IssueCriteriaProps } from "./IssueCriteria"

const STORAGE_KEY = "denrei.issue.criteria"
const FULL_COUNT = 50
const LONG_TEXT_LENGTH = 500
const PROOF_COMMENT_ID = "proof-comment"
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

export const Empty = meta.story({
    args: { criteria: [] },
})

export const AddingFirst = meta.story({
    args: { criteria: [], isAdding: true },
})

export const Adding = meta.story({
    args: { isAdding: true },
})

export const Mixed = meta.story({})

export const MixedDark = meta.story({ globals: { theme: "dark" } })

export const AllPassed = meta.story({
    args: { criteria: sampleCriteria.map((criterion) => ({ ...criterion, status: "passed" })) },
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
})

export const Full = meta.story({ args: { criteria: fullCriteria } })

export const Editing = meta.story({
    args: { editingId: first.criterion_id },
})

export const Collapsed = meta.story({
    beforeEach: () => localStorage.setItem(STORAGE_KEY, "0"),
})

export const WithProof = meta.story({
    args: {
        criteria: [
            { ...first, status: "passed", evidence_comment_id: PROOF_COMMENT_ID },
            { ...second, evidence_comment_id: PROOF_COMMENT_ID },
            third,
        ],
        // biome-ignore lint/a11y/useAnchorContent: the row puts the criterion text into the link
        commentLink: (comment_id) => <a href={`#comment-${comment_id}`} />,
    },
})

export const LoadError = meta.story({
    args: { criteria: [], isLoadingError: true },
})

export const FocusRules = meta.story({})

export const InDialog = meta.story({
    decorators: [
        (Story) => (
            <div role="dialog" aria-label="Peek">
                <Story />
                <button type="button">Other control</button>
            </div>
        ),
    ],
})

export const FocusAfterDelete = meta.story({
    args: { criteria: [first, second, third] },
})

export const PerfMark = meta.story({
    tags: ["perf", "!dev"],
    args: { criteria: fullCriteria },
})
