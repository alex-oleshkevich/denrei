import { expect, fn, waitFor, type within } from "storybook/test"
import preview from "../.storybook/preview"
import { DocumentEditor } from "./DocumentEditor"
import { MEDIA_MARKDOWN, resolveSampleFile } from "./test/sample-files"

const editorMeta = preview.meta({
    title: "Components/Media block controls",
    component: DocumentEditor,
    args: { value: MEDIA_MARKDOWN, resolveFile: resolveSampleFile, onCommit: fn(), "aria-label": "Description" },
})

async function expectMediaBlocks(canvas: ReturnType<typeof within>, count: number) {
    await waitFor(() => expect(canvas.getAllByRole("button", { name: /^Delete / })).toHaveLength(count))
}

export const DeleteAndUndo = editorMeta.story({
    name: "Delete and undo",
    play: async ({ canvas, userEvent }) => {
        await canvas.findByRole("img", { name: "mountains.svg" })
        await expectMediaBlocks(canvas, 4)
        await userEvent.click(canvas.getByRole("button", { name: "Delete mountains.svg" }))
        await waitFor(() => expect(canvas.queryByRole("img", { name: "mountains.svg" })).not.toBeInTheDocument())
        canvas.getByRole("textbox", { name: "Description" }).focus()
        await userEvent.keyboard("{Control>}z{/Control}")
        await expect(await canvas.findByRole("img", { name: "mountains.svg" })).toBeInTheDocument()
    },
})

export const ReadOnlyControls = editorMeta.story({
    name: "Read-only controls",
    args: { editable: false },
    play: async ({ canvas }) => {
        await canvas.findByRole("img", { name: "mountains.svg" })
        await expect(canvas.getAllByRole("button", { name: "View mountains.svg" })[1]).toBeInTheDocument()
        await expect(canvas.getByRole("link", { name: "Download retry-report.pdf" })).toBeInTheDocument()
        await expect(canvas.queryByRole("button", { name: /^Delete/ })).not.toBeInTheDocument()
    },
})
