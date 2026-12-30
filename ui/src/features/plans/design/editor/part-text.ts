import { catalogEntry } from "../catalog/catalog"
import type { CatalogOption } from "../catalog/catalog-types"
import type { Mockup, Part, PartValue } from "../design-types"
import { offeredOptions, ownComponentOf, ownIdOf } from "../own-components"

type NamedOption = { name: string; option: CatalogOption }

/** What a person can change on a part. */
export function optionsOf(part: Pick<Part, "type">, components: readonly Mockup[]): NamedOption[] {
    const component = ownComponentOf(part.type, components)
    if (component) return offeredOptions(component).map(({ name, option }) => ({ name, option }))
    return Object.entries(catalogEntry(part.type)?.options ?? {}).map(([name, option]) => ({ name, option }))
}

export function typeName(type: string, components: readonly Mockup[]) {
    if (ownIdOf(type) !== undefined) return ownComponentOf(type, components)?.name ?? "Missing component"
    return catalogEntry(type)?.label ?? type
}

const isShownText = (value: PartValue | undefined): value is string => typeof value === "string" && value.trim() !== ""

/** The first text that a part shows, which is how a person tells two parts of one kind apart. */
export function partText(part: Part, components: readonly Mockup[]): string | undefined {
    const texts = optionsOf(part, components)
        .filter(({ option }) => option.kind === "text")
        .map(({ name, option }) => part.props[name] ?? option.fallback)
    return texts.find(isShownText)
}

const LABEL_LENGTH = 32

/** Such as “Button “Try again””. */
export function partLabel(part: Part, components: readonly Mockup[]) {
    const text = partText(part, components)
    const name = typeName(part.type, components)
    if (!text) return name
    return `${name} “${text.length > LABEL_LENGTH ? `${text.slice(0, LABEL_LENGTH)}…` : text}”`
}
