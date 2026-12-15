import { useState } from "react"
import { expect, fn, waitFor } from "storybook/test"
import { sampleIssue } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueMain } from "./IssueMain"

const issue = sampleIssue

const meta = preview.meta({
    title: "Blocks/Issues/Issue main",
    component: IssueMain,
    args: { issue: { ...issue, description: "Steps to reproduce:\n1. Open the page" }, onChange: fn() },
    parameters: { layout: "fullscreen" },
    decorators: [
        (Story) => (
            <div className="@container/main">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const title = canvas.getByRole("textbox", { name: "Issue title" })
        await userEvent.clear(title)
        await userEvent.type(title, "A new title")
        await userEvent.tab()
        await expect(args.onChange).toHaveBeenCalledWith({ title: "A new title" })
    },
})

export const EnterSavesTitleAndFocusesDescription = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const description = await canvas.findByRole("textbox", { name: "Description" })
        const title = canvas.getByRole("textbox", { name: "Issue title" })
        await userEvent.clear(title)
        await userEvent.type(title, "A new title{Enter}")
        await expect(args.onChange).toHaveBeenCalledWith({ title: "A new title" })
        await expect(title).toHaveValue("A new title")
        await expect(description).toHaveFocus()
    },
})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvasElement }) => {
        const article = canvasElement.querySelector("article") as HTMLElement
        await expect(article.getBoundingClientRect().width).toBeLessThanOrEqual(
            (article.parentElement as HTMLElement).clientWidth,
        )
    },
})

const LONG_LINE = "x".repeat(160)
const LONG_URL = `https://example.com/${"segment/".repeat(25)}`
const LONG_BODY = `\`\`\`\n${LONG_LINE}\n\`\`\`\n\n${LONG_URL}`

export const LongUnbrokenBodyMobile = meta.story({
    args: { issue: { ...issue, description: LONG_BODY } },
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvasElement }) => {
        const article = canvasElement.querySelector("article") as HTMLElement
        const container = article.parentElement as HTMLElement
        await waitFor(() => expect(canvasElement.querySelector(".ProseMirror")).toBeInTheDocument())
        await expect(article.getBoundingClientRect().width).toBeLessThanOrEqual(container.clientWidth)
        await expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth)
    },
})

export const EmptyBodyKeepsColumnWidth = meta.story({
    args: { issue: { ...issue, description: "" } },
    play: async ({ canvasElement }) => {
        const article = canvasElement.querySelector("article") as HTMLElement
        await expect(article.getBoundingClientRect().width).toBeGreaterThanOrEqual(720)
    },
})

export const SavesDescriptionOnBlur = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(await canvas.findByRole("textbox", { name: "Description" }), " More.")
        await userEvent.tab()
        await expect(args.onChange).toHaveBeenCalledWith({
            description: expect.stringMatching(/Open the page More\.$/),
        })
    },
})

export const EscapeCancelsTitleEdit = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        const title = canvas.getByRole("textbox", { name: "Issue title" })
        const saved = (title as HTMLTextAreaElement).value
        await userEvent.type(title, " sp{Escape}")
        await userEvent.click(document.body)
        await expect(title).toHaveValue(saved)
        await expect(args.onChange).not.toHaveBeenCalled()
    },
})

export const UnchangedTitleSavesNothing = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("textbox", { name: "Issue title" }))
        await userEvent.tab()
        await expect(args.onChange).not.toHaveBeenCalled()
    },
})

export const EmptyDescription = meta.story({ args: { issue: { ...issue, description: "" } } })

export const LongTitle = meta.story({
    args: {
        issue: {
            ...issue,
            title: "Checkout fails when the cart holds more than twenty items and the shipping address includes a very long second line that wraps onto many lines of the title",
        },
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const LiveUpdateWaitsForTheDraft = meta.story({
    render: (args) => {
        const [description, setDescription] = useState(args.issue.description)
        return (
            <>
                <IssueMain
                    {...args}
                    issue={{ ...args.issue, description }}
                    onChange={(change) => {
                        args.onChange(change)
                        if (change.description !== undefined) setDescription(change.description)
                    }}
                />
                <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setDescription("Changed in another tab")}
                >
                    Deliver live update
                </button>
            </>
        )
    },
    play: async ({ canvas, args, userEvent }) => {
        const description = await canvas.findByRole("textbox", { name: "Description" })
        await userEvent.type(description, " Draft.")
        await userEvent.click(canvas.getByRole("button", { name: "Deliver live update" }))
        await userEvent.keyboard("!")
        await expect(description).toHaveTextContent(/Open the page Draft\.!$/)
        await expect(description).not.toHaveTextContent("Changed in another tab")

        await userEvent.tab()
        await expect(args.onChange).toHaveBeenCalledWith({ description: expect.stringMatching(/Draft\.!$/) })
        await userEvent.click(canvas.getByRole("button", { name: "Deliver live update" }))
        await expect(description).toHaveTextContent("Changed in another tab")
    },
})
