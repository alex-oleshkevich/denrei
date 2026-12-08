import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { EpicMain } from "./EpicMain"
import { sampleEpic } from "./epics-sample"

const epic = sampleEpic({
    epic_id: "e1",
    title: "Offline sync",
    description: "Cache the last 7 days of issues so the app works on a plane.",
    hue: "teal",
})

const meta = preview.meta({
    title: "Blocks/Epics/Epic main",
    component: EpicMain,
    args: { epic, onChange: fn() },
    parameters: { layout: "fullscreen" },
    decorators: [
        (Story) => (
            <div className="@container/main w-full">
                <Story />
            </div>
        ),
    ],
})

const titleField = (canvas: { getByLabelText: (label: string) => HTMLElement }) =>
    canvas.getByLabelText("Epic title") as HTMLTextAreaElement

export const Loaded = meta.story({
    play: async ({ canvas }) => {
        await expect(titleField(canvas)).toHaveValue("Offline sync")
        await expect(canvas.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "3 of 8 issues completed")
    },
})

export const NoIssues = meta.story({
    args: {
        epic: { ...epic, state: "planned", counted_issues: 0, completed_issues: 0 },
        children: <p className="mt-6 text-fg-tertiary text-ui">No issues in this epic</p>,
    },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("progressbar")).toHaveAttribute(
            "aria-valuetext",
            "No issues count toward progress",
        )
    },
})

export const AllDone = meta.story({
    args: { epic: { ...epic, state: "done", counted_issues: 6, completed_issues: 6 } },
})

export const LongTitleAndDescription = meta.story({
    args: {
        epic: {
            ...epic,
            title: "Offline-first sync of the last seven days of issues, comments and attachments for the mobile app on a plane",
            description: "Cache the last 7 days of issues so the app works on a plane. ".repeat(12),
        },
    },
})

export const SavesTitleOnEnter = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const field = titleField(canvas)
        await userEvent.clear(field)
        await userEvent.type(field, "Offline sync v2{Enter}")
        await expect(args.onChange).toHaveBeenCalledWith({ title: "Offline sync v2" })
        await expect(field).not.toHaveFocus()
    },
})

export const EmptyTitleKeepsSaved = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const field = titleField(canvas)
        await userEvent.clear(field)
        await userEvent.tab()
        await expect(field).toHaveValue("Offline sync")
        await expect(args.onChange).not.toHaveBeenCalled()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
