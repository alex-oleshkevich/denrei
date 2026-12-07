import { Extension } from "@tiptap/core"
import { TaskItem, TaskList } from "@tiptap/extension-list"
import { Placeholder } from "@tiptap/extensions"
import { Markdown } from "@tiptap/markdown"
import { StarterKit } from "@tiptap/starter-kit"
import type { RefObject } from "react"
import { referenceNode } from "./reference-node"
import { slashItems } from "./slash-items"
import { suggestion } from "./suggestions"
import { SAFE_LINK } from "./syntax"
import type { ReferenceSource } from "./types"

const SlashMenu = Extension.create({
    name: "slashMenu",
    addProseMirrorPlugins() {
        return [
            suggestion(this.editor, "slash", {
                char: "/",
                label: "Insert block",
                empty: "No matches",
                items: slashItems,
            }),
        ]
    },
})

export function documentExtensions(placeholder: string, references: RefObject<readonly ReferenceSource[]>) {
    return [
        StarterKit.configure({
            heading: { levels: [1, 2, 3] },
            underline: false,
            trailingNode: false,
            link: { openOnClick: false, isAllowedUri: (url) => SAFE_LINK.test(url) },
        }),
        TaskList,
        TaskItem.configure({ nested: false }),
        Placeholder.configure({ placeholder }),
        Markdown,
        SlashMenu,
        referenceNode(references),
    ]
}
