import { Extension, InputRule } from "@tiptap/core"
import { TaskItem, TaskList } from "@tiptap/extension-list"
import { Focus, Placeholder } from "@tiptap/extensions"
import { Markdown } from "@tiptap/markdown"
import { StarterKit } from "@tiptap/starter-kit"
import type { RefObject } from "react"
import { CodeHighlight } from "./code-highlight"
import { ColorCode } from "./color-code"
import { embed } from "./embed-node"
import { type MediaFiles, mediaExtensions } from "./media-node"
import { referenceNode } from "./reference-node"
import { callout, codeBlock, table, toggle } from "./rich-block-nodes"
import { slashItems } from "./slash-items"
import { suggestion } from "./suggestions"
import { SAFE_LINK } from "./syntax"
import type { ReferenceSource } from "./types"

const SlashMenu = Extension.create<{ files: RefObject<MediaFiles> }>({
    name: "slashMenu",
    addProseMirrorPlugins() {
        return [
            suggestion(this.editor, "slash", {
                char: "/",
                allowSpaces: true,
                label: "Insert block",
                empty: "No matches",
                items: (query) => slashItems(query, this.options.files.current.upload),
            }),
        ]
    },
})

const MARKDOWN_LINK = /\[([^\][]+)\]\(([^\s()]+)\)$/

const MarkdownLink = Extension.create({
    name: "markdownLink",
    addInputRules() {
        return [
            new InputRule({
                find: MARKDOWN_LINK,
                handler: ({ state, range, match }) => {
                    const [, label = "", href = ""] = match
                    const link = state.schema.marks.link
                    if (!link || !SAFE_LINK.test(href)) return null
                    state.tr.replaceWith(range.from, range.to, state.schema.text(label, [link.create({ href })]))
                },
            }),
        ]
    },
})

export function documentExtensions(
    placeholder: string,
    references: RefObject<readonly ReferenceSource[]>,
    files: RefObject<MediaFiles>,
) {
    return [
        StarterKit.configure({
            heading: { levels: [1, 2, 3] },
            underline: false,
            codeBlock: false,
            trailingNode: false,
            link: { openOnClick: false, isAllowedUri: (url) => SAFE_LINK.test(url) },
        }),
        TaskList,
        TaskItem.configure({ nested: false }),
        Placeholder.configure({ placeholder }),
        Focus.configure({ mode: "shallowest" }),
        Markdown,
        MarkdownLink,
        SlashMenu.configure({ files }),
        ...mediaExtensions(files),
        embed,
        codeBlock,
        callout,
        ...table,
        ...toggle,
        CodeHighlight,
        ColorCode,
        referenceNode(references),
    ]
}
