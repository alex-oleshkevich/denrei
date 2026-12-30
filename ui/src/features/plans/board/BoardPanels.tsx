import { type TabItem, TabPills } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { cn } from "@denrei/kit/lib/utils"
import type { ThemeMode } from "@denrei/kit/theme"
import { X } from "lucide-react"
import { memo, use, useEffect, useMemo } from "react"
import { commandActions } from "@/commands"
import { BOARD_ITEM_COMMAND_IDS } from "@/commands/plan-board-commands"
import { DESIGN_PART_COMMAND_IDS, type ScreenPanel } from "@/commands/plan-design-commands"
import type { Mockup } from "../design/design-types"
import { ComponentsPanel } from "../design/editor/ComponentsPanel"
import { useEditorState } from "../design/editor/editor-state"
import { LayersPanel } from "../design/editor/LayersPanel"
import { OptionsPanel } from "../design/editor/OptionsPanel"
import type { Spot } from "../design/editor/part-changes"
import { boardContext } from "./board-context"
import type { BoardItem } from "./board-data"
import { useBoard, useBoardUi } from "./board-ui"
import { ScreenLookContext } from "./ScreenNode"
import { addPartOf } from "./screen-context"

const TABS: readonly TabItem<ScreenPanel | "">[] = [
    { value: "components", label: "Components" },
    { value: "layers", label: "Layers" },
    { value: "options", label: "Options" },
]

export type BoardPanelsProps = { items: readonly BoardItem[]; mockups: readonly Mockup[] }

/** What a person edits a screen with. It lies over the board, and on a narrow one its tabs stand below. */
export function BoardPanels({ items, mockups }: BoardPanelsProps) {
    const board = useBoard()
    const { ui, editor, screens, workspace, latest } = board
    const { theme, components } = use(ScreenLookContext)
    const isOpen = useBoardUi((state) => state.isPanelOpen)
    const panel = useBoardUi((state) => state.screenPanel)
    const twinId = useBoardUi((state) => state.twinId)
    const selected = useEditorState((state) => state.selected)
    const shown = useMemo(() => {
        const ids = new Set(items.map(({ mockup_id }) => mockup_id))
        return mockups.filter(({ mockup_id }) => (twinId ? mockup_id === twinId : ids.has(mockup_id)))
    }, [items, mockups, twinId])

    useEffect(() => {
        const id = screens.itemOfMockup(selected?.mockup_id ?? null)?.plan_item_id
        if (id && ui.get().keyZone === "layers") screens.bringBack([id])
    }, [selected, ui, screens])

    // The same functions at every edit, so only the fields that changed are drawn again.
    const handle = useMemo(() => {
        const context = () => boardContext(board, latest.current.view)
        return {
            getActions: () => {
                const now = context()
                const ids = now.planDesign?.part ? DESIGN_PART_COMMAND_IDS : BOARD_ITEM_COMMAND_IDS
                return commandActions(ids, { workspace, ...now })
            },
            edit: () => {
                const { planDesign, mockup } = context()
                if (planDesign?.part) planDesign.part.editText?.()
                else mockup?.rename()
            },
            changeTheme: (theme: ThemeMode) => ui.set({ theme }),
            add: (spot: Spot, label: string) => {
                const { selected: into } = editor.getState()
                if (into) ui.set({ dialog: { kind: "addPart", mockup_id: into.mockup_id, spot, label } })
            },
        }
    }, [board, ui, editor, workspace, latest])

    if (shown.length === 0 || (!isOpen && !selected)) return null

    return (
        <section
            aria-label="Screen panel"
            data-screen-panel
            data-keys="panel"
            className={cn(
                "flex shrink-0 flex-col border-line-secondary border-t bg-panel",
                "@xl/board:absolute @xl/board:top-3 @xl/board:right-3 @xl/board:bottom-16 @xl/board:z-7 @xl/board:h-auto @xl/board:w-64 @xl/board:rounded-xl @xl/board:border @xl/board:bg-popover @xl/board:shadow-medium max-md:@xl/board:w-72",
                !isOpen && "@xl/board:hidden",
            )}
        >
            <PanelTabs />
            {/* On a narrow board it lies over the canvas, which keeps its size. */}
            <div
                className={cn(
                    "absolute inset-x-0 bottom-10 z-7 flex h-[46%] flex-col border-line-secondary border-t bg-panel @xl/board:contents",
                    !isOpen && "hidden",
                )}
            >
                {isOpen && panel === "components" && (
                    <ComponentsPanel
                        components={components}
                        onAdd={(type) => addPartOf(board, type)}
                        onEditComponent={screens.openComponent}
                    />
                )}
                {isOpen && panel === "layers" && (
                    <LayersPanel
                        mockups={shown}
                        components={components}
                        getActions={handle.getActions}
                        onEdit={handle.edit}
                    />
                )}
                {isOpen && panel === "options" && (
                    <OptionsPanel
                        mockups={mockups}
                        components={components}
                        theme={theme}
                        onThemeChange={handle.changeTheme}
                        getActions={handle.getActions}
                        onAdd={handle.add}
                        onEditComponent={screens.openComponent}
                    />
                )}
            </div>
        </section>
    )
}

const PanelTabs = memo(function PanelTabs() {
    const { ui, editor, screens } = useBoard()
    const isOpen = useBoardUi((state) => state.isPanelOpen)
    const panel = useBoardUi((state) => state.screenPanel)
    return (
        <div className="flex shrink-0 items-center border-line-secondary border-b px-1">
            <TabPills
                items={TABS}
                value={isOpen ? panel : ""}
                onChange={(screenPanel) => {
                    if (screenPanel) ui.set({ screenPanel })
                    screens.setPanelOpen(true)
                }}
                aria-label="Screen panel"
                className="h-10 min-w-0 flex-1 gap-0.5 [&_button]:px-1.5"
            />
            {isOpen && (
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Close the panel"
                    title="Close the panel"
                    onClick={() => {
                        screens.setPanelOpen(false)
                        editor.focus()
                    }}
                >
                    <X />
                </Button>
            )}
        </div>
    )
})
