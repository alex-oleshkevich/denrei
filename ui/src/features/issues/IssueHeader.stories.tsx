import { expect, fn, screen, waitFor } from "storybook/test"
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

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("link", { name: "Mobile app" })).toBeVisible()
        await expect(canvas.getByText("MOB-12")).toBeVisible()
    },
})

export const MenuOpen = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Issue actions" }))
        await waitFor(() => expect(screen.getByRole("menuitem", { name: "Copy ID" })).toBeVisible())
        await expect(screen.getByRole("menuitem", { name: /Change status/ })).toHaveTextContent("S")

        await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }))
        await expect(onSelect).toHaveBeenCalled()
    },
})

export const WithParent = meta.story({
    args: { parentKey: "MOB-9" },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("link", { name: "MOB-9" })).toHaveAttribute("href", "/acme/issue/MOB-9")
    },
})

export const NoParent = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("link", { name: "MOB-9" })).toBeNull()
    },
})

export const FirstIssue = meta.story({
    args: { previousKey: undefined },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("link", { name: "Previous issue" })).toBeNull()
        await expect(canvas.getByRole("link", { name: "Next issue" })).toBeVisible()
    },
})

export const LastIssue = meta.story({
    args: { nextKey: undefined },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("link", { name: "Previous issue" })).toBeVisible()
        await expect(canvas.queryByRole("link", { name: "Next issue" })).toBeNull()
    },
})

export const LongNames = meta.story({
    args: {
        projectName: "A project with a name that is far too long for the header",
        title: "Checkout fails when the cart holds more than twenty items and the shipping address includes a very long second line",
    },
})

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const Dark = meta.story({ globals: { theme: "dark" } })
