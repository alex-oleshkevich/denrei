import { Toaster } from "@denrei/kit/components/ui/toast"
import { useEffect, useState } from "react"
import { fn } from "storybook/test"
import { KeyboardHost } from "@/test/keyboard-host"
import { ScreenAt } from "@/test/screen-story"
import { usePlan } from "../plans-data"
import { samplePlan } from "../plans-sample"
import BoardPane from "./BoardPane"

const STEP_MS = 60
const INSET_PX = 60
const noEdits = { onAdd: fn(), onChange: fn(), onRemove: fn() }

export type BoardStoryProps = {
    planId: string
    page?: string
    /** Pressed one after the other once they are on the page, to show a selection or an open menu. */
    press?: readonly string[]
    /** Opens the menu of what matches. */
    openMenuOf?: string
}

/** Holds Shift meanwhile, so what is pressed second adds to the selection. */
function usePresses({ press = [], openMenuOf }: Omit<BoardStoryProps, "planId" | "page">) {
    useEffect(() => {
        const left = [...press]
        const hold = (type: string) =>
            document.body.dispatchEvent(new KeyboardEvent(type, { key: "Shift", bubbles: true }))
        const timer = setInterval(() => {
            const next = left[0] ?? openMenuOf
            const element = next && document.querySelector(next)
            if (next && !element) return
            if (element) {
                const { x, y } = element.getBoundingClientRect()
                const at = { bubbles: true, cancelable: true, clientX: x + INSET_PX, clientY: y + INSET_PX }
                element.dispatchEvent(new MouseEvent(left.length > 0 ? "click" : "contextmenu", at))
            }
            if (left.length > 0) {
                hold("keydown")
                return left.shift()
            }
            hold("keyup")
            clearInterval(timer)
        }, STEP_MS)
        return () => clearInterval(timer)
    }, [press, openMenuOf])
}

function PlanBoard({ planId, page, ...presses }: BoardStoryProps) {
    const { plan } = usePlan("acme", planId)
    const [toolbar, setToolbar] = useState<HTMLElement | null>(null)
    usePresses(presses)
    return (
        <div className="flex h-[640px] flex-col bg-panel">
            <div className="@container/toolbar flex h-toolbar shrink-0 items-center border-line-secondary border-b px-3">
                <div ref={setToolbar} className="ml-auto flex items-center gap-1" />
            </div>
            {plan && (
                <BoardPane
                    workspace="acme"
                    plan={plan}
                    toolbar={toolbar}
                    page={page}
                    onSelect={noSelect}
                    onAsk={noAsk}
                    {...noEdits}
                />
            )}
        </div>
    )
}

const noSelect = fn()
const noAsk = fn()

/** The board of a plan with its data mocked, as a story shows it. */
export function BoardStory(props: BoardStoryProps) {
    return (
        <ScreenAt path={`/acme/plans/${samplePlan.plan_id}`}>
            <KeyboardHost />
            <PlanBoard {...props} />
            <Toaster />
        </ScreenAt>
    )
}
