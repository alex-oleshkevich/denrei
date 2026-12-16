import { useState } from "react"
import { fn } from "storybook/test"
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

export const Default = meta.story({})

export const EnterSavesTitleAndFocusesDescription = meta.story({})

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

const LONG_LINE = "x".repeat(160)
const LONG_URL = `https://example.com/${"segment/".repeat(25)}`
const LONG_BODY = `\`\`\`\n${LONG_LINE}\n\`\`\`\n\n${LONG_URL}`

export const LongUnbrokenBodyMobile = meta.story({
    args: { issue: { ...issue, description: LONG_BODY } },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const EmptyBodyKeepsColumnWidth = meta.story({
    args: { issue: { ...issue, description: "" } },
})

export const SavesDescriptionOnBlur = meta.story({})

export const EscapeCancelsTitleEdit = meta.story({})

export const UnchangedTitleSavesNothing = meta.story({})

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
})
