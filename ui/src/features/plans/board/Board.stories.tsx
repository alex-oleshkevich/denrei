import { delay, HttpResponse, http } from "msw"
import { mockPlanBoard } from "@/test/plan-board-handlers"
import { mockPlanDesign } from "@/test/plan-design-handlers"
import { mockPlans } from "@/test/plan-handlers"
import preview from "../../../../.storybook/preview"
import { goneComponents, largeDesign, longTexts } from "../design/editor/design-sample"
import { createdPlan, emptyPlan, longPlan, samplePlan, samplePlans } from "../plans-sample"
import { everyKindBoard, largeBoard, pagedBoard } from "./board-sample"
import { BoardStory } from "./board-story"

const BOARD_URL = "/api/workspaces/:slug/plans/:plan_id/board"
const node = (id: string) => `.react-flow__node[data-id="${id}"]`
const arrow = (id: string) => `.react-flow__edge[data-id="${id}"]`
const strip = (id: string) => `${node(id)} .screen-grip`
const part = (id: string) => `[data-frame^="mockup-queue:"] [data-part="${id}"]`
const button = (label: string) => `button[aria-label="${label}"]`

const meta = preview.meta({
    title: "Blocks/Plans/Board",
    component: BoardStory,
    args: { planId: samplePlan.plan_id },
    parameters: { layout: "fullscreen" },
    beforeEach({ msw }) {
        msw.use(...mockPlans(samplePlans))
    },
})

export const Flow = meta.story({})

export const Empty = meta.story({ args: { planId: emptyPlan.plan_id } })

export const CreatedIssues = meta.story({ args: { planId: createdPlan.plan_id } })

export const LongTitles = meta.story({ args: { planId: longPlan.plan_id } })

export const EveryKind = meta.story({
    args: { planId: emptyPlan.plan_id },
    beforeEach({ msw }) {
        msw.use(...mockPlanBoard({ boards: { [emptyPlan.plan_id]: everyKindBoard } }))
    },
})

const paged = {
    beforeEach({ msw }: { msw: { use: (...handlers: ReturnType<typeof mockPlanBoard>) => void } }) {
        msw.use(...mockPlanBoard({ boards: { [samplePlan.plan_id]: pagedBoard } }))
    },
}

export const PagesOpen = meta.story({ ...paged, args: { press: ["button[aria-label^='Pages']"] } })

export const SecondPage = meta.story({ ...paged, args: { page: "page-questions" } })

export const EmptyPage = meta.story({ ...paged, args: { page: "page-ideas" } })

/** Three hundred items, and twelve screens of sixty parts. */
export const ManyScreens = meta.story({
    beforeEach({ msw }) {
        msw.use(
            ...mockPlanBoard({ boards: { [samplePlan.plan_id]: largeBoard } }),
            ...mockPlanDesign({ mockups: largeDesign }),
        )
    },
})

/** Components that no longer exist, a value that is not known, and texts that do not fit. */
export const OddScreens = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockPlanBoard({ boards: {} }), ...mockPlanDesign({ mockups: [...goneComponents, ...longTexts] }))
    },
})

export const Loading = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(BOARD_URL, async () => delay("infinite")))
    },
})

export const LoadError = meta.story({
    beforeEach({ msw }) {
        msw.use(http.get(BOARD_URL, () => HttpResponse.json({ message: "Server error" }, { status: 500 })))
    },
})

export const SavesFail = meta.story({
    beforeEach({ msw }) {
        msw.use(...mockPlanBoard({ failsToSave: true }), ...mockPlanDesign({ failsToSave: true }))
    },
})

export const StickySelected = meta.story({ args: { press: [node("board-question-lost")] } })

export const ShapeSelected = meta.story({ args: { press: [node("board-signal")] } })

export const ImageSelected = meta.story({ args: { press: [node("board-image")] } })

export const FrameSelected = meta.story({ args: { press: [node("board-frame")] } })

export const ArrowSelected = meta.story({ args: { press: [arrow("arrow-board-signal-board-send")] } })

export const IssueSelected = meta.story({ args: { press: [node("issue-map")] } })

export const BlockerSelected = meta.story({ args: { press: [arrow("blocker:issue-download>issue-map")] } })

export const TwoSelected = meta.story({ args: { press: [node("board-question-lost"), node("board-question-depot")] } })

export const ColorOpen = meta.story({ args: { press: [node("board-question-lost"), button("Change color")] } })

export const ShapeOpen = meta.story({ args: { press: [node("board-deliver"), button("Change shape")] } })

export const TextStyleOpen = meta.story({ args: { press: [node("board-deliver"), button("Change text style")] } })

export const ArrowStyleOpen = meta.story({
    args: { press: [arrow("arrow-board-signal-board-send"), button("Change arrow style")] },
})

export const ItemMenu = meta.story({ args: { openMenuOf: node("board-deliver") } })

export const QuickMenu = meta.story({ args: { openMenuOf: ".react-flow__pane" } })

export const ScreenSelected = meta.story({ args: { press: [strip("board-mockup-queue")] } })

const openPart = [part("queue"), part("queue"), part("queue")]

export const PartSelected = meta.story({ args: { press: openPart } })

export const LayersOpen = meta.story({
    args: {
        press: [strip("board-mockup-queue"), button("Show the panel"), "[data-screen-panel] [role=tab]:nth-child(2)"],
    },
})

export const SideBySide = meta.story({
    args: { press: [strip("board-mockup-queue"), button("Show phone and desktop side by side")] },
})

export const OtherTheme = meta.story({ args: { press: ["button[aria-label^='Show screens in']"] } })

export const PartMenu = meta.story({ args: { press: openPart, openMenuOf: part("queue") } })

export const PhonePartSelected = meta.story({
    args: { press: [...openPart, "[data-screen-panel] [role=tab]:nth-child(3)"] },
    globals: { viewport: { value: "mobile1" } },
})

export const PhoneToolsOpen = meta.story({
    args: { press: ["[aria-label='Board'] > div > button[aria-haspopup]:not([aria-label])"] },
    globals: { viewport: { value: "mobile1" } },
})
