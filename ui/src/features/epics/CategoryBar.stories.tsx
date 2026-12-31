import preview from "../../../.storybook/preview"
import { CategoryBar } from "./CategoryBar"
import { noCounts } from "./epics-sample"

const allCategories = { backlog: 2, unstarted: 1, started: 2, completed: 4, canceled: 1, duplicate: 1 }

const meta = preview.meta({
    title: "Blocks/Epics/Category bar",
    component: CategoryBar,
    args: { counts: allCategories },
})

export const AllCategories = meta.story({})

export const NoIssues = meta.story({ args: { counts: noCounts } })

export const OneCategory = meta.story({ args: { counts: { ...noCounts, started: 3 } } })

export const AllDone = meta.story({ args: { counts: { ...noCounts, completed: 6 } } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Dark = meta.story({ globals: { theme: "dark" } })
