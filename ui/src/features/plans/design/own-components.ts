import { catalogEntry, isKnownValue, optionValue } from "./catalog/catalog"
import type { CatalogOption } from "./catalog/catalog-types"
import type { Mockup, Part, Parts } from "./design-types"
import { childrenOf, idsIn, SCREEN_SLOT } from "./editor/part-tree"

const OWN = "own:"

/** The options of its parts that a component lets each copy change, kept on the part itself. */
export const OFFERED = "offered"

export const ownType = (mockup_id: string) => OWN + mockup_id
export const ownIdOf = (type: string) => (type.startsWith(OWN) ? type.slice(OWN.length) : undefined)

export const ownComponentOf = (type: string, components: readonly Mockup[]) => {
    const mockup_id = ownIdOf(type)
    return mockup_id === undefined ? undefined : components.find((component) => component.mockup_id === mockup_id)
}

type OfferedOption = { name: string; code: string; part_id: string; option_name: string; option: CatalogOption }

const partsInOrder = (parts: Parts, part_id: string): string[] => [
    part_id,
    ...childrenOf(parts, part_id).flatMap((id) => partsInOrder(parts, id)),
]

const camel = (words: string) =>
    words.replace(/[^\p{L}\p{N}]+(.)?/gu, (_, next: string | undefined) => next?.toUpperCase() ?? "")

/** What each copy can change, such as "Button text". A second one of the same name gets a number. */
export function offeredOptions({ content }: Pick<Mockup, "content">): OfferedOption[] {
    const { parts } = content
    if (!parts) return []

    const seen = new Map<string, number>()
    return idsIn(parts, SCREEN_SLOT)
        .flatMap((id) => partsInOrder(parts, id))
        .flatMap((part_id) => {
            const part = parts[part_id]
            const entry = part && catalogEntry(part.type)
            const names = part?.props[OFFERED]
            if (!entry || !Array.isArray(names)) return []

            return names.flatMap((option_name) => {
                const option = entry.options[option_name]
                if (!option) return []
                const label = `${entry.label} ${option.label.toLowerCase()}`
                const count = (seen.get(label) ?? 0) + 1
                seen.set(label, count)
                const shown = count === 1 ? label : `${label} ${count}`
                const code = camel(shown)
                return {
                    name: `${part_id}.${option_name}`,
                    code: code.charAt(0).toLowerCase() + code.slice(1),
                    part_id,
                    option_name,
                    option: {
                        ...option,
                        label: shown,
                        fallback: optionValue(option, part.props[option_name]),
                    } as CatalogOption,
                }
            })
        })
}

/** The parts of a component with the texts and options of one copy. */
export function partsOfCopy(component: Mockup, props: Part["props"]): Parts {
    const { parts } = component.content
    if (!parts) return {}

    const changed = { ...parts }
    for (const { name, part_id, option_name, option } of offeredOptions(component)) {
        const value = props[name]
        const part = changed[part_id]
        if (part && value !== undefined && isKnownValue(option, value))
            changed[part_id] = { ...part, props: { ...part.props, [option_name]: value } }
    }
    return changed
}

/** Whether `component_id` is used in the parts, also deep inside another component. */
export function usesComponent(parts: Parts, component_id: string, components: readonly Mockup[]): boolean {
    const open = Object.values(parts)
    const visited = new Set<string>()
    for (let part = open.pop(); part; part = open.pop()) {
        const used_id = ownIdOf(part.type)
        if (used_id === undefined || visited.has(used_id)) continue
        if (used_id === component_id) return true
        visited.add(used_id)
        open.push(...Object.values(ownComponentOf(part.type, components)?.content.parts ?? {}))
    }
    return false
}
