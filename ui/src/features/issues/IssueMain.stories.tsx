import { useState } from "react"
import { expect, fn } from "storybook/test"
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

export const SavesDescriptionOnBlur = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Description" }), " More.")
        await userEvent.tab()
        await expect(args.onChange).toHaveBeenCalledWith({
            description: "Steps to reproduce:\n1. Open the page More.",
        })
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

export const SaveError = meta.story({ args: { error: "The title field is required." } })

export const Dark = meta.story({ globals: { theme: "dark" } })

export const SaveResponseKeepsNewerDraft = meta.story({
    render: (args) => {
        const [saved, setSaved] = useState(args.issue.description)
        return (
            <>
                <IssueMain {...args} issue={{ ...args.issue, description: saved }} />
                <button type="button" onClick={() => setSaved(`${args.issue.description} First.`)}>
                    Deliver save
                </button>
            </>
        )
    },
    play: async ({ canvas, userEvent }) => {
        const description = canvas.getByRole("textbox", { name: "Description" })
        await userEvent.type(description, " First.")
        await userEvent.tab()
        await userEvent.type(description, " Second.")
        await userEvent.click(canvas.getByRole("button", { name: "Deliver save" }))
        await expect(canvas.getByRole("textbox", { name: "Description" })).toHaveValue(
            "Steps to reproduce:\n1. Open the page First. Second.",
        )
    },
})
