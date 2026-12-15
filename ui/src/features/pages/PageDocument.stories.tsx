import { ReferenceChip, type ReferenceSource } from "@denrei/editor"
import { INTERACTION_BUDGET_MS, OVERLAY_BUDGET_MS, p95ToFrameReady } from "@denrei/kit/test/perf"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageDocument } from "./PageDocument"
import { LONG_PAGE_TITLE, samplePageDetail } from "./pages-sample"
import { captureTitleKeys } from "./title-draft"

const pageSource: ReferenceSource = {
    trigger: "[[",
    label: "Pages",
    empty: "No pages found",
    allowSpaces: true,
    search: (query) =>
        [{ kind: "page", id: "p2", label: "Runbook", hint: "wiki" }].filter((item) =>
            item.label.toLowerCase().includes(query.toLowerCase()),
        ),
}

const mentionSource: ReferenceSource = {
    trigger: "@",
    label: "Mention someone",
    empty: "No matching people",
    search: () => [{ kind: "user", id: "u1", label: "Ana Kim" }],
}

const issueSource: ReferenceSource = {
    trigger: "#",
    label: "Reference an issue",
    empty: "No matching issues",
    search: () => [{ kind: "issue", id: "i1", label: "Checkout fails", hint: "MOB-3" }],
}

const meta = preview.meta({
    title: "Blocks/Pages/PageDocument",
    component: PageDocument,
    args: {
        page: samplePageDetail(),
        references: [mentionSource, issueSource, pageSource],
        renderReference: (reference) => <ReferenceChip label={reference.id} />,
        upload: () => Promise.resolve({ file_id: "f1" }),
        resolveFile: () => Promise.resolve(undefined),
        onChange: fn(),
        onReload: fn(),
        onCopyMine: fn(),
    },
    parameters: { layout: "fullscreen" },
    decorators: [
        (Story) => (
            <div className="@container/main h-svh overflow-auto">
                <Story />
            </div>
        ),
    ],
})

const body = (canvas: ReturnType<typeof within>) => canvas.findByRole("textbox", { name: "Page body" })

const clickBelow = async (editor: HTMLElement, click: (element: Element) => Promise<void>) => {
    const { left, bottom } = editor.getBoundingClientRect()
    const target = document.elementFromPoint(left + 20, bottom + 16)
    if (target) await click(target)
}

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("textbox", { name: "Page title" })).toHaveValue("Release checklist")
        await expect(canvas.getByRole("button", { name: "Choose an icon" })).toHaveTextContent("📦")
        await expect(await canvas.findByRole("heading", { name: "Before the freeze" })).toBeVisible()
    },
})

export const SavesBodyOnBlur = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(await body(canvas), " More.")
        await userEvent.tab()
        await expect(args.onChange).toHaveBeenCalledWith({
            body: expect.stringMatching(/More\.$/),
            base_version: 3,
        })
    },
})

export const UnchangedBodySendsNothing = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(await body(canvas))
        await userEvent.tab()
        await expect(args.onChange).not.toHaveBeenCalled()
    },
})

export const TitleSavesOnBlur = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const title = canvas.getByRole("textbox", { name: "Page title" })
        await userEvent.clear(title)
        await userEvent.type(title, "Launch plan")
        await userEvent.tab()
        await expect(args.onChange).toHaveBeenCalledWith({ title: "Launch plan" })
    },
})

export const EnterSavesTitle = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const title = canvas.getByRole("textbox", { name: "Page title" })
        await userEvent.clear(title)
        await userEvent.type(title, "Launch plan{Enter}")
        await expect(args.onChange).toHaveBeenCalledWith({ title: "Launch plan" })
        await expect(await body(canvas)).toHaveFocus()
    },
})

export const EscapeKeepsTitle = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const title = canvas.getByRole("textbox", { name: "Page title" })
        await userEvent.type(title, " draft{Escape}")
        await expect(title).toHaveValue("Release checklist")
        await expect(args.onChange).not.toHaveBeenCalled()
    },
})

export const NewPageSelectsTitle = meta.story({
    args: { page: samplePageDetail({ title: "Untitled", icon: null, body: "", discardable: true }) },
    play: async ({ canvas }) => {
        const title = canvas.getByRole("textbox", { name: "Page title" }) as HTMLTextAreaElement
        await waitFor(() => expect(title).toHaveFocus())
        await expect(title.selectionEnd - title.selectionStart).toBe("Untitled".length)
    },
})

export const ClickingFocusedUntitledKeepsSelection = meta.story({
    args: { page: samplePageDetail({ title: "Untitled", icon: null, body: "", discardable: true }) },
    play: async ({ canvas, userEvent }) => {
        const title = canvas.getByRole("textbox", { name: "Page title" })
        await waitFor(() => expect(title).toHaveFocus())
        await userEvent.click(title)
        await userEvent.keyboard("slowTitle")
        await expect(title).toHaveValue("slowTitle")
    },
})

export const TitleSavesWhileTyping = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const title = canvas.getByRole("textbox", { name: "Page title" })
        await userEvent.clear(title)
        await userEvent.type(title, "Launch plan")
        await expect(title).toHaveFocus()
        await waitFor(() => expect(args.onChange).toHaveBeenCalledWith({ title: "Launch plan" }))
    },
})

export const KeysTypedBeforeMountFillTitle = meta.story({
    args: { page: samplePageDetail({ title: "Untitled", icon: null, body: "", discardable: true }) },
    beforeEach: () => {
        captureTitleKeys()
        for (const key of "Plan") window.dispatchEvent(new KeyboardEvent("keydown", { key }))
    },
    play: async ({ canvas, args }) => {
        await expect(canvas.getByRole("textbox", { name: "Page title" })).toHaveValue("Plan")
        await waitFor(() => expect(args.onChange).toHaveBeenCalledWith({ title: "Plan" }))
    },
})

export const EmptyBodyShowsHint = meta.story({
    args: { page: samplePageDetail({ body: "" }) },
    play: async ({ canvasElement }) => {
        await waitFor(() =>
            expect(canvasElement.querySelector("[data-placeholder]")).toHaveAttribute(
                "data-placeholder",
                "Write something. Type / for blocks, [[ or # for objects, @ for people.",
            ),
        )
    },
})

const LONG_LINE = "x".repeat(160)
const LONG_URL = `https://example.com/${"segment/".repeat(25)}`
const LONG_BODY = `\`\`\`\n${LONG_LINE}\n\`\`\`\n\n${LONG_URL}`

export const LongUnbrokenBodyMobile = meta.story({
    args: { page: samplePageDetail({ body: LONG_BODY }) },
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
    args: { page: samplePageDetail({ body: "" }) },
    play: async ({ canvasElement }) => {
        const article = canvasElement.querySelector("article") as HTMLElement
        await expect(article.getBoundingClientRect().width).toBeGreaterThanOrEqual(720)
    },
})

export const FullWidthFillsTheContainer = meta.story({
    args: { page: samplePageDetail({ full_width: true }) },
    play: async ({ canvasElement }) => {
        const article = canvasElement.querySelector("article") as HTMLElement
        const container = article.parentElement as HTMLElement
        await expect(article.getBoundingClientRect().width).toBeCloseTo(container.clientWidth, 0)
        await expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth)
    },
})

export const FullWidthBeatsTheDefaultColumnBesideProperties = meta.story({
    args: { page: samplePageDetail({ full_width: true }) },
    decorators: [
        (Story) => (
            <div className="@container/main w-188">
                <Story />
            </div>
        ),
    ],
    play: async ({ canvasElement }) => {
        await waitFor(() => expect(canvasElement.querySelector(".ProseMirror")).toBeInTheDocument())
        const editor = canvasElement.querySelector(".ProseMirror") as HTMLElement
        await expect(editor.getBoundingClientRect().width).toBeGreaterThan(690)
    },
})

export const FullWidthMobile = meta.story({
    args: { page: samplePageDetail({ full_width: true, body: LONG_BODY }) },
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvasElement }) => {
        const article = canvasElement.querySelector("article") as HTMLElement
        const container = article.parentElement as HTMLElement
        await waitFor(() => expect(canvasElement.querySelector(".ProseMirror")).toBeInTheDocument())
        await expect(article.getBoundingClientRect().width).toBeCloseTo(container.clientWidth, 0)
        await expect(container.scrollWidth).toBeLessThanOrEqual(container.clientWidth)
    },
})

export const PickersOpenInBody = meta.story({
    args: { page: samplePageDetail({ body: "" }) },
    play: async ({ canvas, userEvent }) => {
        const editor = await body(canvas)
        await userEvent.click(editor)
        await userEvent.keyboard("[[[[run")
        await expect(await screen.findByText("Runbook")).toBeVisible()
        await userEvent.keyboard("{Escape}")
        await userEvent.keyboard(" #")
        await expect(await screen.findByText("Checkout fails")).toBeVisible()
        await userEvent.keyboard("{Escape} @")
        await expect(await screen.findByText("Ana Kim")).toBeVisible()
    },
})

export const PickIcon = meta.story({
    args: { page: samplePageDetail({ icon: null }) },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Choose an icon" }))
        await userEvent.type(await screen.findByRole("searchbox", { name: "Search emoji" }), "rocket")
        await userEvent.click(await screen.findByRole("gridcell", { name: "Rocket" }))
        await expect(args.onChange).toHaveBeenCalledWith({ icon: "🚀" })
    },
})

export const RemoveIcon = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Choose an icon" }))
        await userEvent.click(await screen.findByRole("button", { name: "Remove icon" }))
        await expect(args.onChange).toHaveBeenCalledWith({ icon: null })
    },
})

export const NoEmojiMatch = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Choose an icon" }))
        await userEvent.type(await screen.findByRole("searchbox", { name: "Search emoji" }), "zzzzqqq")
        await expect(await screen.findByText("No emoji found")).toBeVisible()
    },
})

export const Conflict = meta.story({
    args: { conflict: { message: "This page changed since version 3.", version: 4, body: "Their text" } },
    play: async ({ canvas, args, userEvent }) => {
        await expect(canvas.getByRole("alert")).toHaveTextContent("This page changed since you opened it.")
        await userEvent.click(canvas.getByRole("button", { name: "Copy my text" }))
        await expect(args.onCopyMine).toHaveBeenCalledTimes(1)
        await userEvent.click(canvas.getByRole("button", { name: "Reload" }))
        await expect(args.onReload).toHaveBeenCalledTimes(1)
    },
})

export const ConflictHoldsSaves = meta.story({
    args: { conflict: { message: "This page changed since version 3.", version: 4, body: "Their text" } },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(await body(canvas), " More.")
        await userEvent.tab()
        await expect(args.onChange).not.toHaveBeenCalled()
    },
})

export const Trashed = meta.story({
    args: { page: samplePageDetail({ deleted_at: "2026-12-05T09:00:00Z" }) },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("textbox", { name: "Page title" })).toHaveAttribute("readonly")
        await expect(await body(canvas)).toHaveAttribute("contenteditable", "false")
    },
})

export const LongTitle = meta.story({
    args: { page: samplePageDetail({ title: LONG_PAGE_TITLE }) },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("textbox", { name: "Page title" })).toHaveValue(LONG_PAGE_TITLE)
    },
})

export const PerfTitleKeystroke = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const title = (await canvas.findByRole("textbox", { name: "Page title" })) as HTMLTextAreaElement
        title.focus()
        const p95 = await p95ToFrameReady({
            run: () => {
                title.value += "a"
                title.dispatchEvent(new InputEvent("input", { bubbles: true, data: "a", inputType: "insertText" }))
            },
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

export const PerfPickerOpen = meta.story({
    tags: ["perf", "!dev"],
    args: { page: samplePageDetail({ body: "" }) },
    play: async ({ canvas }) => {
        const editor = await body(canvas)
        editor.focus()
        const p95 = await p95ToFrameReady({
            prepare: () => {
                document.execCommand("selectAll")
                document.execCommand("delete")
            },
            run: () => document.execCommand("insertText", false, "[["),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const EmptyPageFocusesOnClickBelow = meta.story({
    args: { page: samplePageDetail({ body: "" }) },
    play: async ({ canvas, userEvent }) => {
        const editor = await body(canvas)
        await expect(editor).not.toHaveFocus()
        await clickBelow(editor, userEvent.click)
        await waitFor(() => expect(editor).toHaveFocus())
    },
})

export const ContentPageFocusesAtEndOnClickBelow = meta.story({
    play: async ({ canvas, userEvent }) => {
        const editor = await body(canvas)
        await clickBelow(editor, userEvent.click)
        await waitFor(() => expect(editor).toHaveFocus())
        const { anchorNode, anchorOffset } = window.getSelection() ?? {}
        await expect(editor.lastElementChild?.contains(anchorNode ?? null)).toBe(true)
        await expect(anchorOffset).toBe(anchorNode?.textContent?.length)
    },
})

export const TrashedPageIgnoresClickBelow = meta.story({
    args: { page: samplePageDetail({ body: "", deleted_at: "2026-12-05T09:00:00Z" }) },
    play: async ({ canvas, userEvent }) => {
        const editor = await body(canvas)
        await clickBelow(editor, userEvent.click)
        await expect(editor).not.toHaveFocus()
    },
})

const FILLER = "Each step keeps the release moving and names who owns it.\n\n".repeat(14)
const OUTLINE_BODY = ["Before the freeze", "Cut the release branch", "Write the notes", "Ship it"]
    .map((title) => `## ${title}\n\n${FILLER}`)
    .join("")

const outline = (canvas: ReturnType<typeof within>) => canvas.findByRole("navigation", { name: "On this page" })

export const OutlineOnTheRightEdge = meta.story({
    args: { page: samplePageDetail({ body: OUTLINE_BODY }) },
    play: async ({ canvas, canvasElement, userEvent }) => {
        const nav = await outline(canvas)
        await expect(nav).toBeVisible()
        await userEvent.tab()
        const container = canvasElement.querySelector("article")?.parentElement as HTMLElement
        const article = canvasElement.querySelector("article") as HTMLElement
        await expect(nav.getBoundingClientRect().left).toBeGreaterThan(article.getBoundingClientRect().right)
        await expect(nav.getBoundingClientRect().right).toBeLessThanOrEqual(container.getBoundingClientRect().right)
        await expect(within(nav).getAllByRole("button")).toHaveLength(4)
    },
})

export const OutlineJumpsToHeading = meta.story({
    args: { page: samplePageDetail({ body: OUTLINE_BODY }) },
    play: async ({ canvas, canvasElement, userEvent }) => {
        const nav = await outline(canvas)
        await userEvent.tab()
        await userEvent.click(within(nav).getByRole("button", { name: "Write the notes" }))
        const container = canvasElement.querySelector("article")?.parentElement as HTMLElement
        const heading = canvasElement.querySelector("#write-the-notes") as HTMLElement
        await waitFor(() =>
            expect(heading.getBoundingClientRect().top - container.getBoundingClientRect().top).toBeLessThan(8),
        )
        await waitFor(() =>
            expect(within(nav).getByRole("button", { name: "Write the notes" })).toHaveAttribute(
                "aria-current",
                "location",
            ),
        )
    },
})

export const OutlineHiddenWithOneHeading = meta.story({
    args: { page: samplePageDetail({ body: `## Only section\n\n${FILLER}` }) },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("heading", { name: "Only section" })).toBeVisible()
        await expect(canvas.queryByRole("navigation", { name: "On this page" })).toBeNull()
    },
})

export const OutlineHiddenOnPhone = meta.story({
    args: { page: samplePageDetail({ body: OUTLINE_BODY }) },
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("heading", { name: "Before the freeze" })).toBeVisible()
        await expect(canvas.queryByRole("navigation", { name: "On this page" })).toBeNull()
    },
})

export const OutlineDark = meta.story({
    args: { page: samplePageDetail({ body: OUTLINE_BODY }) },
    globals: { theme: "dark" },
    play: async ({ canvas }) => {
        await expect(await outline(canvas)).toBeVisible()
    },
})

export const NoIconStaysQuiet = meta.story({
    args: { page: samplePageDetail({ icon: null }) },
    play: async ({ canvas, userEvent }) => {
        const tile = canvas.getByRole("button", { name: "Choose an icon" })
        await expect(getComputedStyle(tile).opacity).toBe("0")
        await userEvent.tab()
        await expect(tile).toHaveFocus()
        await expect(getComputedStyle(tile).opacity).toBe("1")
    },
})

export const IconStaysVisible = meta.story({
    play: async ({ canvas }) => {
        await expect(getComputedStyle(canvas.getByRole("button", { name: "Choose an icon" })).opacity).toBe("1")
    },
})

export const AddBlockButtonHiddenWhenNarrow = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await body(canvas))
        await canvas.findByRole("button", { name: /actions$/ })
        await expect(canvas.queryByRole("button", { name: "Add block below" })).toBeNull()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
    play: async ({ canvas, canvasElement }) => {
        await expect(getComputedStyle(canvas.getByRole("textbox", { name: "Page title" })).fontSize).toBe("28px")
        const article = canvasElement.querySelector("article") as HTMLElement
        await expect(article.getBoundingClientRect().width).toBeLessThanOrEqual(
            (article.parentElement as HTMLElement).clientWidth,
        )
    },
})
