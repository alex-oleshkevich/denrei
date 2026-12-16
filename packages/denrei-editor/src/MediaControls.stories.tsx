import { fn } from "storybook/test"
import preview from "../.storybook/preview"
import { DocumentEditor } from "./DocumentEditor"
import { MEDIA_MARKDOWN, resolveSampleFile } from "./test/sample-files"

const editorMeta = preview.meta({
    title: "Components/Media block controls",
    component: DocumentEditor,
    args: { value: MEDIA_MARKDOWN, resolveFile: resolveSampleFile, onCommit: fn(), "aria-label": "Description" },
})

export const DeleteAndUndo = editorMeta.story({
    name: "Delete and undo",
})

export const ReadOnlyControls = editorMeta.story({
    name: "Read-only controls",
    args: { editable: false },
})
