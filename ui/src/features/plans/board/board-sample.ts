import type { BoardShape } from "@/commands/plan-board-commands"
import { DEVICE_SIZE, type Mockup } from "../design/design-types"
import { bannerMockup, dispatcherMockup, htmlMockup, queueMockup } from "../design/mockups/mockups-sample"
import type { BoardBody, BoardItem, BoardItemKind } from "./board-data"

const LARGE_COLUMNS = 20
const LARGE_COUNT = 300
const LARGE_STEP = { x: 256, y: 144 }

export const SAMPLE_IMAGE_ID = "file-dead-zones"

const item = (
    plan_item_id: string,
    kind: BoardItemKind,
    [x, y, w, h]: readonly [number, number, number, number],
    body: BoardBody,
    rest: Partial<BoardItem> = {},
): BoardItem => ({
    plan_item_id,
    kind,
    body,
    x,
    y,
    w,
    h,
    z: 2,
    frame_id: null,
    from_id: null,
    to_id: null,
    file_id: null,
    mockup_id: null,
    page_id: null,
    sort_order: null,
    ...rest,
})

const step = (id: string, shape: BoardShape, text: string, x: number, y: number, rest?: Partial<BoardItem>) =>
    item(id, "shape", [x, y, 176, 80], { shape, text }, rest)

const arrow = (from_id: string, to_id: string, body: BoardBody = {}) =>
    item(`arrow-${from_id}-${to_id}`, "arrow", [0, 0, 0, 0], { heads: "end", ...body }, { from_id, to_id, z: 1 })

const SCREENS_TOP = 528

const screen = ({ mockup_id, device }: Mockup, x: number) => {
    const { width, height } = DEVICE_SIZE[device]
    return item(`board-${mockup_id}`, "screen", [x, SCREENS_TOP, width, height], {}, { mockup_id })
}

const phone = { frame_id: "board-frame" }

/** How a delivery without a signal gets to the depot, and its screens. Two screens of the plan have no place yet. */
export const sampleBoard: BoardItem[] = [
    item("board-title", "text", [0, -112, 976, 56], {
        text: "A delivery without a signal",
        size: "title",
        is_bold: true,
        align: "left",
    }),
    item("board-frame", "frame", [224, 0, 752, 208], { text: "On the phone, no signal", hue: "blue" }, { z: 1 }),
    step("board-open", "actor", "The courier opens the app", 0, 80),
    step("board-deliver", "step", "Marks the parcel as delivered", 256, 80, phone),
    step("board-saved", "data", "Saved on the phone", 512, 80, phone),
    step("board-signal", "decision", "Is the signal back?", 768, 80, phone),
    step("board-send", "step", "Sends what is waiting, in order", 1072, 80),
    step("board-sent", "actor", "The depot sees the delivery", 1328, 80),
    item("board-question-lost", "sticky", [512, 272, 160, 160], {
        text: "What if the phone is lost before it sends?",
        hue: "amber",
    }),
    item("board-question-depot", "sticky", [1072, 272, 160, 160], {
        text: "What if the depot changed the stop meanwhile?",
        hue: "pink",
    }),
    item(
        "board-image",
        "image",
        [1568, 16, 320, 180],
        { text: "Map of the dead zones", drawn: { w: 640, h: 360 } },
        { file_id: SAMPLE_IMAGE_ID },
    ),
    arrow("board-open", "board-deliver"),
    arrow("board-deliver", "board-saved"),
    arrow("board-saved", "board-signal"),
    arrow("board-signal", "board-send", { text: "Yes" }),
    arrow("board-saved", "board-question-lost", { line: "curved" }),
    arrow("board-send", "board-sent"),
    arrow("board-send", "board-question-depot", { line: "straight", heads: "none" }),
    screen(bannerMockup, 0),
    screen(queueMockup, 640),
    screen(dispatcherMockup, 1120),
    item("board-note", "sticky", [416, 528, 160, 160], {
        text: "The courier has gloves on. Keep it to one tap.",
        hue: "teal",
    }),
    arrow("board-deliver", "board-mockup-banner"),
    arrow("board-signal", "board-mockup-queue", { text: "Not yet" }),
    arrow("board-sent", "board-mockup-dispatcher"),
    arrow("board-mockup-banner", "board-mockup-queue", { heads: "both" }),
    arrow("board-mockup-queue", "board-mockup-dispatcher", { text: "Signal is back" }),
]

const page = (id: string, text: string, sort_order: number) => item(id, "page", [0, 0, 0, 0], { text }, { sort_order })

/** The same board with its open questions on a page of their own, and a page that is still empty. */
export const pagedBoard: BoardItem[] = [
    page("page-flow", "Delivery flow", 1),
    page("page-questions", "Open questions", 2),
    page("page-ideas", "Ideas for a later release of the courier app", 3),
    ...sampleBoard,
    ...[
        step("page-lost", "decision", "Is the phone lost?", 0, 0),
        step("page-block", "step", "Block the phone at the depot", 256, 0),
        arrow("page-lost", "page-block", { text: "Yes" }),
        item("page-sticky", "sticky", [0, 160, 160, 160], { text: "Who may block a phone?", hue: "amber" }),
        screen(htmlMockup, 640),
    ].map((placed) => ({ ...placed, page_id: "page-questions" })),
]

/** A board with as many items as a large workshop leaves behind. */
export const largeBoard: BoardItem[] = Array.from({ length: LARGE_COUNT }, (_, index) => {
    const x = (index % LARGE_COLUMNS) * LARGE_STEP.x
    const y = Math.floor(index / LARGE_COLUMNS) * LARGE_STEP.y
    return step(`large-${index}`, index % 7 === 0 ? "decision" : "step", `Step ${index + 1}`, x, y)
}).flatMap((node, index, nodes) => {
    const next = nodes[index + 1]
    return next && (index + 1) % LARGE_COLUMNS !== 0 ? [node, arrow(node.plan_item_id, next.plan_item_id)] : [node]
})

const colors = { sticky: "teal", shape: "purple", text: "red" } as const

/** One item of every kind, each with a color, a lock or a long text somewhere. */
export const everyKindBoard: BoardItem[] = [
    ...(["box", "step", "ellipse", "decision", "actor", "triangle", "io", "data"] as const).map((shape, index) =>
        item(`kind-${shape}`, "shape", [(index % 4) * 224, Math.floor(index / 4) * 128, 176, 96], {
            shape,
            text: `Shape ${index + 1}`,
            ...(index % 2 === 1 && { hue: colors.shape }),
        }),
    ),
    item("kind-sticky", "sticky", [0, 288, 160, 160], { text: "A note", hue: colors.sticky }),
    item("kind-long", "sticky", [208, 288, 160, 160], {
        text: "A courier hands the parcel to a neighbor because nobody opens the door, and the customer wants to know at once which neighbor has it and until when it can be picked up.",
        hue: "amber",
        align: "left",
    }),
    item("kind-text", "text", [416, 288, 224, 32], { text: "A large heading", size: "large", is_bold: true }),
    item("kind-locked", "text", [416, 368, 224, 32], { text: "Locked text", hue: colors.text, is_locked: true }),
    item("kind-ink", "ink", [672, 288, 160, 80], {
        points: [
            { x: 0, y: 40 },
            { x: 30, y: 5 },
            { x: 60, y: 70 },
            { x: 95, y: 10 },
            { x: 130, y: 60 },
            { x: 160, y: 30 },
        ],
        drawn: { w: 160, h: 80 },
        hue: "green",
    }),
    item("kind-card", "card", [672, 400, 240, 96], {
        target: {
            kind: "issue",
            target_id: "01900000-0000-7000-8000-000000000001",
            key: "MOB-12",
            title: "Scanner loses the last code in the basement",
            status: { name: "In Progress", category: "started" },
        },
    }),
    item("kind-epic", "card", [944, 400, 240, 96], {
        target: { kind: "epic", target_id: "epic-1", key: "MOB", title: "Faster handover at the door" },
    }),
    item(
        "kind-image",
        "image",
        [944, 0, 240, 135],
        { text: "Map", drawn: { w: 640, h: 360 } },
        { file_id: SAMPLE_IMAGE_ID },
    ),
    item("kind-image-gone", "image", [944, 176, 240, 135], { text: "Gone" }, { file_id: "file-gone" }),
    item("kind-arrow", "arrow", [0, 512, 176, 64], { heads: "both", line: "curved", hue: "orange", text: "Both ways" }),
    item("kind-line", "arrow", [240, 512, 176, 64], { heads: "none", line: "straight" }),
]
