import { ReferenceChip } from "@denrei/editor"
import { QueryClientProvider } from "@tanstack/react-query"
import { HttpResponse, http } from "msw"
import { expect, fn, waitFor, within } from "storybook/test"
import { useLinkSearchSource } from "@/features/issues"
import { queryClient } from "@/lib/query-client"
import preview from "../../../.storybook/preview"
import { EpicMain, type EpicMainProps } from "./EpicMain"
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
        await expect(await canvas.findByRole("textbox", { name: "Description" })).toHaveFocus()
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
    args: { epic: { ...epic, description: LONG_BODY } },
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
    args: { epic: { ...epic, description: "" } },
    play: async ({ canvasElement }) => {
        const article = canvasElement.querySelector("article") as HTMLElement
        await expect(article.getBoundingClientRect().width).toBeGreaterThanOrEqual(720)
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

export const EpicChip = meta.story({
    args: {
        epic: { ...epic, description: "Follows [[epic:e2]] closely." },
        renderReference: ({ kind }) => <ReferenceChip label={kind === "epic" ? "Store review" : "Other"} />,
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Store review")).toBeVisible()
    },
})

const SUGGESTIONS = [
    { id: "p1", kind: "page", title: "Launch plan", home: "MOB", state: "live" },
    { id: "e2", kind: "epic", title: "Launch", home: "MOB", state: "live" },
]

function LinkSourceMain(args: EpicMainProps) {
    const source = useLinkSearchSource("acme")
    return (
        <QueryClientProvider client={queryClient}>
            <EpicMain {...args} references={[source]} />
        </QueryClientProvider>
    )
}

export const PicksEpicFromLinkSource = meta.story({
    render: (args) => <LinkSourceMain {...args} />,
    args: { epic: { ...epic, description: "" } },
    beforeEach: ({ msw }) => {
        msw.use(http.get("/api/workspaces/acme/link-targets/search", () => HttpResponse.json(SUGGESTIONS)))
    },
    play: async ({ canvas, args, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const page = within(document.body)
        await userEvent.type(editor, "[[[[lau")
        const menu = await page.findByRole("listbox", { name: "Link a page or epic" })
        await waitFor(() => expect(within(menu).getAllByRole("option")).toHaveLength(2))
        await userEvent.click(within(menu).getByRole("option", { name: /Launch MOB/ }))
        await waitFor(() => expect(page.queryByRole("listbox")).toBeNull())
        await userEvent.tab()
        await expect(args.onChange).toHaveBeenCalledWith({ description: "[[epic:e2]] " })
    },
})

export const UndoRemovesEpicChip = meta.story({
    ...PicksEpicFromLinkSource.input,
    play: async ({ canvas, args, userEvent }) => {
        const editor = await canvas.findByRole("textbox", { name: "Description" })
        const page = within(document.body)
        await userEvent.type(editor, "[[[[lau")
        const menu = await page.findByRole("listbox", { name: "Link a page or epic" })
        await waitFor(() => expect(within(menu).getAllByRole("option")).toHaveLength(2))
        await userEvent.click(within(menu).getByRole("option", { name: /Launch MOB/ }))
        await waitFor(() => expect(page.queryByRole("listbox")).toBeNull())
        await userEvent.keyboard("{Control>}z{/Control}")
        await userEvent.tab()
        await expect(args.onChange).not.toHaveBeenCalledWith({ description: expect.stringContaining("[[epic:") })
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const LongUnbrokenTitleMobile = meta.story({
    args: { epic: { ...epic, title: "L".repeat(255) } },
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas }) => {
        const title = titleField(canvas)
        await expect(title.getBoundingClientRect().width).toBeLessThanOrEqual(
            (title.closest("article") as HTMLElement).clientWidth,
        )
    },
})
