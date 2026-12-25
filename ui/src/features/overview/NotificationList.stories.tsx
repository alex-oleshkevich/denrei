import preview from "../../../.storybook/preview"
import { NotificationList } from "./overview-blocks"
import { sampleOverview } from "./overview-sample"

const { notifications, projects } = sampleOverview().facts

const meta = preview.meta({
    title: "Blocks/Overview/Notifications",
    component: NotificationList,
    args: { notifications, projectNames: Object.fromEntries(projects.map(({ key, name }) => [key, name])) },
})

export const Default = meta.story({})

export const OneProject = meta.story({
    args: { notifications: notifications.filter(({ project_key }) => project_key === "DEN"), projectNames: undefined },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
