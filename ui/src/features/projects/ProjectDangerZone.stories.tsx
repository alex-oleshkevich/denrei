import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ProjectDangerZone } from "./ProjectDangerZone"

const meta = preview.meta({
    component: ProjectDangerZone,
    title: "Blocks/Projects/Danger zone",
    args: { projectName: "Payments", onDelete: fn(async () => undefined) },
    decorators: [
        (Story) => (
            <div className="mx-auto w-full max-w-[688px] p-4">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const DialogOpen = meta.story({})

export const ConfirmsTheDelete = meta.story({})
