import { type ReactNode, useState } from "react"
import { fn } from "storybook/test"
import type { Mockup } from "../design-types"
import { createDesignEditor, EditorContext, type Selected } from "./editor-state"

export type PanelStoryProps = { mockups: readonly Mockup[]; selected?: Selected; children: ReactNode }

/** One tab of the screen panel, as wide as on the board. */
export function PanelStory({ mockups, selected, children }: PanelStoryProps) {
    const [editor] = useState(() => {
        const created = createDesignEditor({
            mockups: () => mockups,
            actions: { edit: fn(), moveEdits: fn(), rename: fn(), setDevice: fn() },
            root: { current: null },
            selectScreen: fn(),
            focus: fn(),
            doStep: fn(),
        })
        if (selected) created.select(selected)
        return created
    })
    return (
        <EditorContext value={editor}>
            <div className="flex h-160 w-64 flex-col rounded-lg border border-line-secondary bg-panel">{children}</div>
        </EditorContext>
    )
}
