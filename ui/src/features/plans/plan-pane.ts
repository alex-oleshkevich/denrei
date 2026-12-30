import type { NewPlanItem, PlanItemChange, PlanView } from "./plans-data"

export type PlanEdits = {
    onAdd: (item: NewPlanItem) => void
    /** An answer that resolves to false means the change was refused. */
    onChange: (plan_item_id: string, change: PlanItemChange) => unknown
    onRemove: (plan_item_id: string, title: string) => void
}

/** Something selected in a pane that the next chat message is about. */
export type PlanSelection = { item_id: string; label: string }

export type PlanPaneProps = PlanEdits & {
    workspace: string
    plan: PlanView
    /** The place in the tab row where a pane portals its own controls. */
    toolbar: HTMLElement | null
    /** The open page of the board. Nothing for the first. */
    page?: string
    onPageChange?: (page: string | undefined) => void
    /** What the board brings into view, once. */
    reveal?: readonly string[]
    onRevealed?: () => void
    onSelect: (selection: readonly PlanSelection[]) => void
    /** Opens the chat and puts the text in the message box. Without a chat there is nobody to ask. */
    onAsk?: (text: string) => void
    /** Opens the chat at the message a fact came from. */
    onShowMessage?: (entry_id: string, session_id: string) => void
}
