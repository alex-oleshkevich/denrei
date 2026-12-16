import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageMenu } from "./PageMenu"

const meta = preview.meta({
    title: "Blocks/Pages/PageMenu",
    component: PageMenu,
    args: {
        workspace: "acme",
        commands: {
            title: "Release checklist",
            isTrashed: false,
            isFullWidth: false,
            rename: fn(),
            newSubpage: fn(),
            duplicate: fn(),
            openPicker: fn(),
            copyLink: fn(),
            toggleFullWidth: fn(),
            trash: fn(),
        },
    },
    decorators: [
        (Story) => (
            <div className="flex h-64 w-80 justify-end p-4">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const CopyLink = meta.story({})

export const Rename = meta.story({})

export const NewSubpage = meta.story({})

export const Duplicate = meta.story({})

export const MoveTo = meta.story({})

export const FullWidthOff = meta.story({})

export const FullWidthOn = meta.story({
    args: {
        commands: {
            title: "Release checklist",
            isTrashed: false,
            isFullWidth: true,
            newSubpage: fn(),
            duplicate: fn(),
            copyLink: fn(),
            toggleFullWidth: fn(),
            trash: fn(),
        },
    },
})

export const MoveToTrash = meta.story({})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})

export const Dark = meta.story({ globals: { theme: "dark" } })
