import { shift } from "@floating-ui/dom"
import type { Editor, Range } from "@tiptap/core"
import { type EditorState, PluginKey } from "@tiptap/pm/state"
import { ReactRenderer } from "@tiptap/react"
import Suggestion from "@tiptap/suggestion"
import { SuggestionList, type SuggestionListItem, type SuggestionListProps } from "./SuggestionList"

const VIEWPORT_PADDING_PX = 8

export type SuggestionItem = SuggestionListItem & { run: (editor: Editor, range: Range) => void }

type SuggestionConfig = {
    char: string
    allowSpaces?: boolean
    label: string
    empty: string
    items: (query: string) => SuggestionItem[] | Promise<SuggestionItem[]>
}

const pickerKeys = new WeakSet<PluginKey>()

export function isPickerOpen(state: EditorState) {
    return state.plugins.some(
        (plugin) => plugin.spec.key && pickerKeys.has(plugin.spec.key) && plugin.getState(state).active,
    )
}

function setAttribute(element: Element, name: string, value: string | undefined) {
    if (value) element.setAttribute(name, value)
    else element.removeAttribute(name)
}

export function suggestion(editor: Editor, name: string, { char, allowSpaces, label, empty, items }: SuggestionConfig) {
    const pluginKey = new PluginKey<{ range: Range }>(`suggestion-${name}`)
    pickerKeys.add(pluginKey)

    return Suggestion<SuggestionItem>({
        editor,
        pluginKey,
        char,
        allowSpaces,
        allow: ({ state, range }) =>
            !state.doc.resolve(range.from).parent.type.spec.code &&
            !state.doc
                .resolve(range.to)
                .marks()
                .some((mark) => mark.type.spec.code),
        items: ({ query }) => items(query),
        floatingUi: { strategy: "fixed", middleware: [shift({ padding: VIEWPORT_PADDING_PX })] },
        render: () => {
            let renderer: ReactRenderer<unknown, SuggestionListProps> | undefined
            let unmount: (() => void) | undefined
            let shown: SuggestionItem[] = []
            let active = 0

            // Pick with the live range: the shown items can trail the last typed key by one fetch.
            const pick = (item: SuggestionItem | undefined) => {
                const range = pluginKey.getState(editor.state)?.range
                if (item && range) item.run(editor, range)
            }
            const listProps = (): SuggestionListProps => ({
                label,
                empty,
                items: shown,
                active: shown[active]?.id ?? "",
                onActiveChange: (id) => {
                    active = shown.findIndex((item) => item.id === id)
                    renderer?.updateProps(listProps())
                },
                onActiveOption: (option) => {
                    setAttribute(editor.view.dom, "aria-controls", option?.closest("[role=listbox]")?.id)
                    setAttribute(editor.view.dom, "aria-activedescendant", option?.id)
                },
                onPick: (id) => pick(shown.find((item) => item.id === id)),
            })

            return {
                onUpdate(props) {
                    if (props.loading) return
                    shown = props.items
                    active = 0
                    if (renderer) {
                        renderer.updateProps(listProps())
                        return
                    }
                    renderer = new ReactRenderer(SuggestionList, {
                        editor: props.editor,
                        props: listProps(),
                        className: "z-50",
                    })
                    unmount = props.mount(renderer.element)
                },
                onKeyDown({ event }) {
                    if (shown.length === 0) return false
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                        active = (active + (event.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length
                        renderer?.updateProps(listProps())
                        return true
                    }
                    if (event.key === "Enter" || event.key === "Tab") {
                        pick(shown[active])
                        return true
                    }
                    return false
                },
                onExit() {
                    editor.view.dom.removeAttribute("aria-controls")
                    editor.view.dom.removeAttribute("aria-activedescendant")
                    unmount?.()
                    renderer?.destroy()
                    renderer = undefined
                    shown = []
                },
            }
        },
    })
}
