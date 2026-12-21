import preview from "../../../.storybook/preview"
import { ReleaseLink } from "./ReleaseLink"

const meta = preview.meta({
    title: "Blocks/Issues/Release link",
    component: ReleaseLink,
    args: { workspace: "acme", projectKey: "MOB", release_id: "r1" },
})

export const Default = meta.story({})

export const Dark = meta.story({ globals: { theme: "dark" } })
