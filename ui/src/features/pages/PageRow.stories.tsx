import { expect, fn, screen } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageRow, TrashedPageRow } from "./PageRow"
import { LONG_PAGE_TITLE, samplePage, sampleTrashedPages } from "./pages-sample"

const [trashed] = sampleTrashedPages as [(typeof sampleTrashedPages)[number]]
const page = samplePage(1, { title: "Release checklist", icon: "📦" })

const meta = preview.meta({
    title: "Blocks/Pages/PageRow",
    component: PageRow,
    args: { page, workspace: "acme" },
    decorators: [
        (Story) => (
            <div className="@container/panel max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("link", { name: "Release checklist" })).toHaveAttribute(
            "href",
            expect.stringMatching(/^\/acme\/pages\/release-checklist-/),
        )
    },
})

export const Nested = meta.story({
    args: { depth: 2, hasChildren: true, expanded: true, onToggleExpand: fn(), onAddSubpage: fn() },
    play: async ({ canvas, userEvent, args }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Collapse Release checklist" }))
        await expect(args.onToggleExpand).toHaveBeenCalledWith(page.page_id)
        await userEvent.click(canvas.getByRole("button", { name: "Add subpage to Release checklist" }))
        await expect(args.onAddSubpage).toHaveBeenCalledWith(page.page_id)
    },
})

export const WithRowMenu = meta.story({
    args: {
        getActions: () => [
            { id: "copy", label: "Copy link", onSelect: fn() },
            { id: "trash", label: "Move to trash", destructive: true, onSelect: fn() },
        ],
    },
    play: async ({ canvas, userEvent }) => {
        // GIVEN a row with actions
        // WHEN it is right-clicked
        await userEvent.pointer({
            keys: "[MouseRight]",
            target: canvas.getByRole("link", { name: "Release checklist" }),
        })

        // THEN the menu lists the actions
        await expect(await screen.findByRole("menuitem", { name: "Copy link" })).toBeVisible()
        await expect(screen.getByRole("menuitem", { name: "Move to trash" })).toBeVisible()
    },
})

export const WithParentPath = meta.story({
    args: { parentPath: "Mobile handbook › SSO rollout" },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("in Mobile handbook › SSO rollout")).toBeVisible()
    },
})

export const Dragging = meta.story({
    args: { dragging: true, dragHandle: {} },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Drag to reorder Release checklist" })).toBeVisible()
    },
})

export const DropInside = meta.story({
    args: { dropZone: "inside" },
    play: async ({ canvasElement }) => {
        await expect(canvasElement.querySelector("[data-list-row]")).toHaveAttribute("data-drop-zone", "inside")
    },
})

export const DropBefore = meta.story({
    args: { dropZone: "before", depth: 1 },
    play: async ({ canvasElement }) => {
        await expect(canvasElement.querySelector("[data-list-row]")).toHaveAttribute("data-drop-zone", "before")
    },
})

export const DropAfter = meta.story({
    args: { dropZone: "after", depth: 1 },
    globals: { theme: "dark" },
    play: async ({ canvasElement }) => {
        await expect(canvasElement.querySelector("[data-list-row]")).toHaveAttribute("data-drop-zone", "after")
    },
})

export const WithoutIconOrTitle = meta.story({
    args: { page: samplePage(2, { title: "" }) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Untitled")).toBeVisible()
    },
})

export const LongTitle = meta.story({
    args: { page: samplePage(3, { title: LONG_PAGE_TITLE, icon: "🚀" }) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText(LONG_PAGE_TITLE)).toHaveAttribute("title", LONG_PAGE_TITLE)
    },
})

export const Trashed = meta.story({
    render: () => <TrashedPageRow page={trashed} onRestore={fn()} onDeleteForever={fn()} />,
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Restore Old notes" })).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Delete forever Old notes" })).toBeVisible()
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
