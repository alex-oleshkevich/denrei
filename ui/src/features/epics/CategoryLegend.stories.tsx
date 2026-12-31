import preview from "../../../.storybook/preview"
import { CategoryLegend } from "./CategoryBar"
import { noCounts } from "./epics-sample"

const allCategories = { backlog: 2, unstarted: 1, started: 2, completed: 4, canceled: 1, duplicate: 1 }

const meta = preview.meta({
    title: "Blocks/Epics/Category legend",
    component: CategoryLegend,
    args: { counts: allCategories },
    decorators: [
        (Story) => (
            <div className="w-72">
                <Story />
            </div>
        ),
    ],
})

export const AllCategories = meta.story({})

export const OneRow = meta.story({ args: { counts: { ...noCounts, completed: 1 } } })

export const ZeroRowsHidden = meta.story({ args: { counts: { ...noCounts, completed: 4, started: 2, canceled: 1 } } })

export const Dark = meta.story({ globals: { theme: "dark" } })
