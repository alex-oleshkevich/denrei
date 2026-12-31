import { catalogEntry, optionValue } from "../catalog/catalog"
import type { Mockup, Part, Parts, PartValue } from "../design-types"
import { offeredOptions, ownComponentOf } from "../own-components"
import { sizeOf } from "./part-size"
import { idsIn, MAIN_SLOT, SCREEN_SLOT, type Slot, slotsOf } from "./part-tree"

const INDENT = "    "
const LINE_LENGTH = 100

const indent = (code: string) => code.replace(/^(?=.)/gm, INDENT)
const isSame = (a: PartValue, b: PartValue) => JSON.stringify(a) === JSON.stringify(b)

function attribute(name: string, value: PartValue): string {
    if (value === true) return name
    if (typeof value === "string" && !/["\n]/.test(value)) return `${name}="${value}"`
    return `${name}={${JSON.stringify(value)}}`
}

const asChild = (text: string) => (/[{}<>\n]/.test(text) ? `{${JSON.stringify(text)}}` : text)

const pascal = (name: string) =>
    name
        .split(/[^\p{L}\p{N}]+/u)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join("")

type CodeParts = { tag: string; attributes: string[]; text?: string }

function headOf(part: Part, mockups: readonly Mockup[]): CodeParts {
    const opened = mockups.find(({ mockup_id }) => mockup_id === part.opens_id)
    const opens = opened ? [attribute("opens", opened.key ?? opened.name)] : []
    const sizes = (["width", "height"] as const).flatMap((name) => {
        const size = sizeOf(part.props, name)
        return size === undefined ? [] : [attribute(name, size)]
    })

    const component = ownComponentOf(part.type, mockups)
    if (component)
        return {
            tag: pascal(component.name) || "Component",
            attributes: [
                ...offeredOptions(component).flatMap(({ name, code, option }) => {
                    const value = optionValue(option, part.props[name])
                    return isSame(value, option.fallback) ? [] : [attribute(code, value)]
                }),
                ...sizes,
                ...opens,
            ],
        }

    const attributes: string[] = []
    let text: string | undefined
    for (const [name, option] of Object.entries(catalogEntry(part.type)?.options ?? {})) {
        const value = optionValue(option, part.props[name])
        if (name === "text" && typeof value === "string") text = value
        else if (option.kind === "text" ? value !== "" : !isSame(value, option.fallback))
            attributes.push(attribute(name, value))
    }
    return { tag: part.type, attributes: [...attributes, ...sizes, ...opens], text }
}

/** One part and everything in it, as an agent would write it. `mockups` has the screens it opens and the components. */
export function partToCode(parts: Parts, part_id: string, mockups: readonly Mockup[]): string {
    const part = parts[part_id]
    if (!part) return ""
    const { tag, attributes, text } = headOf(part, mockups)

    for (const { name } of slotsOf(parts, part_id)) {
        const code = slotToCode(parts, { parent: part_id, slot: name }, mockups)
        if (name !== MAIN_SLOT && code) {
            const isOne = idsIn(parts, { parent: part_id, slot: name }).length === 1
            attributes.push(
                `${name}={${isOne ? `\n${indent(code)}\n` : `\n${INDENT}<>\n${indent(indent(code))}\n${INDENT}</>\n`}}`,
            )
        }
    }

    const oneLine = [tag, ...attributes].join(" ")
    const isShort = oneLine.length < LINE_LENGTH && !oneLine.includes("\n")
    const head = isShort ? oneLine : `${tag}\n${indent(attributes.join("\n"))}\n`
    const children = slotToCode(parts, { parent: part_id, slot: MAIN_SLOT }, mockups)
    if (children) return `<${head}>\n${indent(children)}\n</${tag}>`
    if (text) return `<${head}>${asChild(text)}</${tag}>`
    return isShort ? `<${head} />` : `<${head}/>`
}

function slotToCode(parts: Parts, slot: Slot, mockups: readonly Mockup[]) {
    return idsIn(parts, slot)
        .map((id) => partToCode(parts, id, mockups))
        .join("\n")
}

export const screenToCode = (parts: Parts, mockups: readonly Mockup[]) => slotToCode(parts, SCREEN_SLOT, mockups)
