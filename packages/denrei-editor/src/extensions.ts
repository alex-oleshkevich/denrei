import { type AnyExtension, Extension, InputRule, type MarkdownTokenizer, type Node } from "@tiptap/core"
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

// Numbers only: upstream also makes lists of "a." and "it.", and no markdown reader but this one does.
// It also keeps one space too many under a number, so a code block there gains one on every save.
function numberedList(list: AnyExtension) {
    const tokenizer = list.config.markdownTokenizer as MarkdownTokenizer
    const tokenize: MarkdownTokenizer["tokenize"] = (source, tokens, lexer) => {
        let column = 0
        let fenced = false
        const shifted = source.split("\n").map((line) => {
            const marker = line.match(/^\s*\d+[.)]/)
            if (marker) column = marker[0].length
            if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
            const text = fenced ? line : line.replace(/^(\s*[a-z]+)([.)]\s)/i, "$1\\$2")
            return !marker && text.search(/\S/) > column ? text.slice(1) : text
        })
        const token = tokenizer.tokenize(shifted.join("\n"), tokens, lexer)
        return token && { ...token, raw: source.split("\n", token.raw?.split("\n").length).join("\n") }
    }
    return (list as Node).extend({
        addAttributes() {
            return { ...this.parent?.(), type: { default: null, parseHTML: () => null } }
        },
        // Upstream's paste handler makes lists of "a." lines too.
        addProseMirrorPlugins() {
            const plugins = this.parent?.() ?? []
            for (const { props } of plugins) {
                const paste = props.handlePaste
                props.handlePaste = function (view, event, slice) {
                    const isLettered = /^\s*[a-z]+[.)]\s/im.test(event.clipboardData?.getData("text/plain") ?? "")
                    return isLettered ? false : paste?.call(this, view, event, slice)
                }
            }
            return plugins
        },
        markdownTokenizer: { ...tokenizer, tokenize },
    })
}

// Code goes together with other marks. It ranks last, so that markdown puts it inside them.
const Starter = StarterKit.extend({
    addExtensions() {
        const extensions = this.parent?.() ?? []
        const code = extensions.filter((item) => item.name === "code")
        return [
            ...extensions
                .filter((item) => !code.includes(item))
                .map((item) => (item.name === "orderedList" ? numberedList(item) : item)),
            ...code.map((item) => item.extend({ excludes: "code" })),
        ]
    },
})

export function documentExtensions(
    placeholder: string,
    references: RefObject<readonly ReferenceSource[]>,
    files: RefObject<MediaFiles>,
    isShared = false,
) {
    return [
        Starter.configure({
            undoRedo: isShared ? false : undefined,
            heading: { levels: [1, 2, 3] },
            underline: false,
            codeBlock: false,
            trailingNode: false,
            link: { openOnClick: false, isAllowedUri: (url) => SAFE_LINK.test(url) },
        }),
        TaskList,
        TaskItem.configure({ nested: true }),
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
