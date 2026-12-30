import type { ReferenceRowActions } from "@denrei/kit/components/app/reference-row"
import type { Command } from "./registry"

export type PlanFactContext = {
    list?: {
        add(): void
        moveCursor(step: 1 | -1): void
    }
    /** The fact that has focus, or whose menu is open. */
    fact?: {
        isPinned: boolean
        /** Focus is in a field or button of the row, which takes Enter and Backspace itself. */
        isFocusInside?: boolean
        edit(): void
        answer?(): void
        changeKind(): void
        setPinned(is_pinned: boolean): void
        showMessage?(): void
        openPage?(): void
        ask?(): void
        remove(): void
    }
}

export type PlanReferencesContext = {
    open(): void
    addFile(): void
    addLink(): void
    /** The reference that has focus in the open dialog. */
    reference?: ReferenceRowActions
}

export const planFactsCommands: readonly Command[] = [
    {
        id: "plan-fact-add",
        title: "Add fact",
        section: "Plan",
        keywords: ["new", "create", "decision", "constraint", "risk", "question"],
        scope: "planFact",
        movesFocus: true,
        when: ({ planFact }) => planFact?.list !== undefined,
        run: ({ planFact }) => planFact.list?.add(),
    },
    {
        id: "plan-fact-next",
        title: "Next fact",
        section: "List",
        hotkey: "J",
        scope: "planFact",
        movesFocus: true,
        when: ({ planFact }) => planFact?.list !== undefined,
        run: ({ planFact }) => planFact.list?.moveCursor(1),
    },
    {
        id: "plan-fact-previous",
        title: "Previous fact",
        section: "List",
        hotkey: "K",
        scope: "planFact",
        movesFocus: true,
        when: ({ planFact }) => planFact?.list !== undefined,
        run: ({ planFact }) => planFact.list?.moveCursor(-1),
    },
    {
        id: "plan-fact-answer",
        title: "Answer",
        section: "Plan",
        keywords: ["question", "decide", "decision"],
        scope: "planFact",
        movesFocus: true,
        when: ({ planFact }) => planFact?.fact?.answer !== undefined,
        run: ({ planFact }) => planFact.fact?.answer?.(),
    },
    {
        id: "plan-fact-edit",
        title: "Edit",
        section: "Plan",
        keywords: ["fact", "text", "rename"],
        hotkey: "Enter",
        hotkeyWhen: ({ planFact }) => !planFact?.fact?.isFocusInside,
        scope: "planFact",
        movesFocus: true,
        when: ({ planFact }) => planFact?.fact !== undefined,
        run: ({ planFact }) => planFact.fact?.edit(),
    },
    {
        id: "plan-fact-kind",
        title: "Change kind…",
        section: "Plan",
        keywords: ["fact", "decision", "constraint", "user", "metric", "risk", "question"],
        scope: "planFact",
        when: ({ planFact }) => planFact?.fact !== undefined,
        run: ({ planFact }) => planFact.fact?.changeKind(),
    },
    {
        id: "plan-fact-pin",
        title: "Pin",
        section: "Plan",
        keywords: ["fact", "top"],
        scope: "planFact",
        when: ({ planFact }) => planFact?.fact?.isPinned === false,
        run: ({ planFact }) => planFact.fact?.setPinned(true),
    },
    {
        id: "plan-fact-unpin",
        title: "Unpin",
        section: "Plan",
        keywords: ["fact"],
        scope: "planFact",
        when: ({ planFact }) => planFact?.fact?.isPinned === true,
        run: ({ planFact }) => planFact.fact?.setPinned(false),
    },
    {
        id: "plan-fact-show-message",
        title: "Show message in chat",
        section: "Plan",
        keywords: ["fact", "source"],
        scope: "planFact",
        startsGroup: true,
        when: ({ planFact }) => planFact?.fact?.showMessage !== undefined,
        run: ({ planFact }) => planFact.fact?.showMessage?.(),
    },
    {
        id: "plan-fact-open-page",
        title: "Open web page",
        section: "Plan",
        keywords: ["fact", "source", "link"],
        scope: "planFact",
        when: ({ planFact }) => planFact?.fact?.openPage !== undefined,
        run: ({ planFact }) => planFact.fact?.openPage?.(),
    },
    {
        id: "plan-fact-ask",
        title: "Ask about this",
        section: "Plan",
        keywords: ["fact", "agent", "chat"],
        scope: "planFact",
        movesFocus: true,
        when: ({ planFact }) => planFact?.fact?.ask !== undefined,
        run: ({ planFact }) => planFact.fact?.ask?.(),
    },
    {
        id: "plan-fact-delete",
        title: "Delete",
        section: "Plan",
        keywords: ["fact", "remove"],
        hotkey: "Mod+Backspace",
        hotkeyWhen: ({ planFact }) => !planFact?.fact?.isFocusInside,
        destructive: true,
        startsGroup: true,
        scope: "planFact",
        movesFocus: true,
        when: ({ planFact }) => planFact?.fact !== undefined,
        run: ({ planFact }) => planFact.fact?.remove(),
    },
    {
        id: "plan-references-open",
        title: "Open references",
        section: "Plan",
        keywords: ["files", "links", "context"],
        scope: "planReferences",
        movesFocus: true,
        run: ({ planReferences }) => planReferences.open(),
    },
    {
        id: "plan-references-add-file",
        title: "Add files to references…",
        section: "Plan",
        keywords: ["upload", "attach"],
        scope: "planReferences",
        run: ({ planReferences }) => planReferences.addFile(),
    },
    {
        id: "plan-references-add-link",
        title: "Add link to references…",
        section: "Plan",
        keywords: ["url", "web"],
        scope: "planReferences",
        run: ({ planReferences }) => planReferences.addLink(),
    },
    {
        id: "plan-reference-rename",
        title: "Rename reference",
        section: "Plan",
        keywords: ["file", "link", "name"],
        scope: "planReferences",
        movesFocus: true,
        when: ({ planReferences }) => planReferences?.reference?.rename !== undefined,
        run: ({ planReferences }) => planReferences.reference?.rename?.(),
    },
    {
        id: "plan-reference-remove",
        title: "Remove reference",
        section: "Plan",
        keywords: ["file", "link", "delete"],
        destructive: true,
        scope: "planReferences",
        movesFocus: true,
        when: ({ planReferences }) => planReferences?.reference?.remove !== undefined,
        run: ({ planReferences }) => planReferences.reference?.remove?.(),
    },
]
