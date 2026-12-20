import preview from "../../../.storybook/preview"
import { PermissionList } from "./permission-list"

const meta = preview.meta({
    title: "Components/Permission List",
    component: PermissionList,
    tags: ["autodocs"],
})

export const ReadOnly = meta.story({
    args: {
        permissions: ["Metadata", "Pull requests", "Checks", "Commit statuses", "Members"].map((name) => ({
            name,
            access: "Read only",
        })),
    },
})
