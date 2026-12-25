import {
    ALL_PROJECTS,
    type OverviewAction,
    type OverviewBlock,
    type OverviewChart,
    type OverviewFacts,
    type OverviewGoal,
    type OverviewNotification,
    type OverviewPageData,
    type OverviewPicture,
    type OverviewPullRequest,
    type OverviewRelease,
} from "./overview-sample"

type Filled<T extends string, Item> = { type: T; heading?: string; aside?: boolean; items: Item[] }

export type TextBlock = Extract<OverviewBlock, { type: "text" }>

export type ShownBlock =
    | TextBlock
    | Filled<"actions", OverviewAction>
    | Filled<"notifications", OverviewNotification>
    | Filled<"goals", OverviewGoal>
    | Filled<"pull_requests", OverviewPullRequest>
    | Filled<"pictures", OverviewPicture>
    | Filled<"release", OverviewRelease>
    | Filled<"chart", OverviewChart>

export type ActionsBlock = Extract<ShownBlock, { type: "actions" }>

export type ArrangedPage = { opening: TextBlock[]; actions: ActionsBlock[]; rest: ShownBlock[] }

type IsShown = (item: { project_key: string }) => boolean

function fill(block: OverviewBlock, facts: OverviewFacts, isShown: IsShown): ShownBlock {
    const pick = <Item extends { project_key: string }>(items: Item[], idOf: (item: Item) => string, ids: string[]) =>
        ids.flatMap((id) => items.find((item) => idOf(item) === id) ?? []).filter(isShown)

    switch (block.type) {
        case "text":
            return block
        case "actions":
            return { ...block, items: pick(facts.actions, (item) => item.action_id, block.ids) }
        case "notifications":
            return { ...block, items: pick(facts.notifications, (item) => item.notification_id, block.ids) }
        case "goals":
            return { ...block, items: pick(facts.goals, (item) => item.goal_id, block.ids) }
        case "pull_requests":
            return { ...block, items: pick(facts.pull_requests, (item) => item.pull_request_id, block.ids) }
        case "pictures":
            return { ...block, items: pick(facts.pictures, (item) => item.picture_id, block.ids) }
        case "release":
            return { ...block, items: pick(facts.releases, (item) => item.release_id, [block.id]) }
        case "chart":
            return { ...block, items: pick(facts.charts, (item) => item.chart_id, [block.id]) }
    }
}

export function arrangeBlocks(page: OverviewPageData, facts: OverviewFacts, project: string): ArrangedPage {
    const isShown: IsShown = ({ project_key }) => project === ALL_PROJECTS || project_key === project
    const blocks = page.blocks
        .map((block) => fill(block, facts, isShown))
        .filter((block) => (block.type === "text" ? isShown(block) : block.items.length > 0))

    const firstOther = blocks.findIndex((block) => block.type !== "text")
    const opening = blocks.slice(0, firstOther === -1 ? blocks.length : firstOther) as TextBlock[]
    const later = blocks.slice(opening.length)
    const actions = later.filter((block) => block.type === "actions")

    const listed = new Set(page.blocks.flatMap((block) => (block.type === "actions" ? block.ids : [])))
    const unlisted = facts.actions.filter((action) => !listed.has(action.action_id) && isShown(action))
    if (unlisted.length > 0)
        actions.push({
            type: "actions",
            heading: listed.size > 0 ? "Also waiting for you" : undefined,
            items: unlisted,
        })

    return { opening, actions, rest: later.filter((block) => block.type !== "actions") }
}
