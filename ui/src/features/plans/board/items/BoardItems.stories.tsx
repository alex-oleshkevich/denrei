import type { ReactNode } from "react"
import { fn } from "storybook/test"
import { mockPlans } from "@/test/plan-handlers"
import { ScreenAt } from "@/test/screen-story"
import preview from "../../../../../.storybook/preview"
import { createdPlan, longPlan, samplePlan, samplePlans } from "../../plans-sample"
import type { FullBoard } from "../board-context"
import type { BoardItem, BoardItemKind } from "../board-data"
import { newItem } from "../board-edits"
import { everyKindBoard } from "../board-sample"
import { BoardProvider, createBoardUi } from "../board-ui"
import { ImageItem } from "./ImageItem"
import { IssueCard } from "./IssueCard"
import { FrameItem, InkItem, LinkCard } from "./OtherItems"
import { ShapeItem, TextItem } from "./ShapeItem"
import { type BoardItemProps, StickyNote } from "./StickyNote"

const ofKind = (kind: BoardItemKind) => everyKindBoard.filter((item) => item.kind === kind)

type ItemsProps = { editingId?: string; children: ReactNode }

/** Items without the canvas. They read only the state of the board, so that is all there is of it. */
function Items({ editingId, children }: ItemsProps) {
    const ui = createBoardUi()
    ui.set({ editingId })
    const board = { ui, workspace: "acme", revealText: fn(), commitText: fn(), focus: fn() }
    return (
        <ScreenAt path="/acme/plans/plan-offline">
            <BoardProvider value={board as unknown as FullBoard}>
                <div className="flex flex-wrap items-start gap-6 p-6">{children}</div>
            </BoardProvider>
        </ScreenAt>
    )
}

const Sized = ({ item: { w, h }, children }: { item: BoardItem; children: ReactNode }) => (
    <div className="flex" style={{ width: w, minHeight: h }}>
        {children}
    </div>
)

const meta = preview.meta({
    title: "Blocks/Plans/BoardItems",
    component: Items,
    parameters: { layout: "fullscreen" },
    beforeEach({ msw }) {
        msw.use(...mockPlans(samplePlans))
    },
})

const show = (Item: (props: BoardItemProps) => ReactNode, kind: BoardItemKind, isSelected = false) =>
    ofKind(kind).map((item) => (
        <Sized key={item.plan_item_id} item={item}>
            <Item item={item} isSelected={isSelected} />
        </Sized>
    ))

export const StickyNotes = meta.story({ args: { children: show(StickyNote, "sticky") } })

export const StickyNoteSelected = meta.story({ args: { children: show(StickyNote, "sticky", true) } })

export const StickyNoteEdited = meta.story({
    args: { editingId: "kind-sticky", children: show(StickyNote, "sticky", true) },
})

export const Shapes = meta.story({ args: { children: show(ShapeItem, "shape") } })

export const Texts = meta.story({ args: { children: show(TextItem, "text") } })

export const Drawing = meta.story({ args: { children: show(InkItem, "ink") } })

export const Images = meta.story({ args: { children: show(ImageItem, "image") } })

export const Cards = meta.story({ args: { children: show(LinkCard, "card") } })

export const CardNotFound = meta.story({
    args: {
        children: ofKind("card")
            .slice(0, 1)
            .map((item) => (
                <Sized key={item.plan_item_id} item={item}>
                    <LinkCard item={{ ...item, body: {} }} isSelected={false} />
                </Sized>
            )),
    },
})

const frame = newItem("frame", { text: "On the phone" }, { x: 0, y: 0, w: 480, h: 240 }, 1)

export const Frame = meta.story({
    args: {
        children: (
            <Sized item={frame}>
                <FrameItem item={frame} isSelected={false} isDropTarget={false} />
            </Sized>
        ),
    },
})

export const FrameTakesAnItem = meta.story({
    args: {
        children: (
            <Sized item={frame}>
                <FrameItem item={frame} isSelected={false} isDropTarget />
            </Sized>
        ),
    },
})

const cardsOf = ({ issues, epics }: typeof samplePlan, isSelected = false) =>
    issues.map((issue) => (
        <div key={issue.plan_item_id} className="flex h-24 w-60">
            <IssueCard
                issue={issue}
                epicTitle={epics.find(({ plan_item_id }) => plan_item_id === issue.epic_item_id)?.title ?? ""}
                hue="teal"
                isSelected={isSelected}
            />
        </div>
    ))

export const DraftIssues = meta.story({ args: { children: cardsOf(samplePlan) } })

export const CreatedIssues = meta.story({ args: { children: cardsOf(createdPlan) } })

export const LongIssueTitles = meta.story({ args: { children: cardsOf(longPlan) } })

export const IssuesSelected = meta.story({ args: { children: cardsOf(samplePlan, true) } })
