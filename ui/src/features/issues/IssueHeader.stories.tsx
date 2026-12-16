import { fn } from "storybook/test"
import { PanelFrame } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { IssueHeader } from "./IssueHeader"

const onSelect = fn()
const getActions = () => [
    { id: "copy-id", label: "Copy ID", onSelect },
    { id: "status", label: "Change status…", shortcut: "S", onSelect },
    { id: "delete", label: "Delete", destructive: true, onSelect },
]

const meta = preview.meta({
    title: "Blocks/Issues/Issue header",
    component: IssueHeader,
    args: {
        workspace: "acme",
        projectKey: "MOB",
        projectName: "Mobile app",
        issueKey: "MOB-12",
        title: "Login button does nothing on Safari",
        status: { name: "In Progress", category: "started" },
        previousKey: "MOB-11",
        nextKey: "MOB-13",
        getActions,
    },
    parameters: { layout: "fullscreen" },
    decorators: [
        (Story) => (
            <PanelFrame>
                <Story />
            </PanelFrame>
        ),
    ],
})

export const Default = meta.story({})

export const MenuOpen = meta.story({})

export const WithParent = meta.story({
    args: { parentKey: "MOB-9" },
})

export const NoParent = meta.story({})

export const FirstIssue = meta.story({
    args: { previousKey: undefined },
})

export const LastIssue = meta.story({
    args: { nextKey: undefined },
})

export const LongNames = meta.story({
    args: {
        projectName: "A project with a name that is far too long for the header",
        title: "Checkout fails when the cart holds more than twenty items and the shipping address includes a very long second line",
    },
})

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Dark = meta.story({ globals: { theme: "dark" } })
