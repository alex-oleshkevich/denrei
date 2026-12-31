import type { PartValue } from "../design-types"
import { actionEntries } from "./actions"
import type { CatalogEntry, CatalogOption, CatalogSlot, Direction } from "./catalog-types"
import { dataEntries } from "./data"
import { feedbackEntries } from "./feedback"
import { formEntries } from "./forms"
import { ICONS } from "./icons"
import { layoutEntries } from "./layout"
import { navigationEntries } from "./navigation"
import { overlayEntries } from "./overlays"
import { textEntries } from "./text"

export const CATALOG: readonly CatalogEntry[] = [
    ...layoutEntries,
    ...textEntries,
    ...actionEntries,
    ...formEntries,
    ...navigationEntries,
    ...dataEntries,
    ...overlayEntries,
    ...feedbackEntries,
]

const byType = new Map(CATALOG.map((entry) => [entry.type, entry]))

export const catalogEntry = (type: string) => byType.get(type)

/** A stored value can be of an older kind, so what does not fit is not used. */
export function isKnownValue(option: CatalogOption, value: PartValue): boolean {
    if (option.kind === "text") return typeof value === "string"
    if (option.kind === "flag") return typeof value === "boolean"
    if (option.kind === "number") return typeof value === "number"
    if (option.kind === "list") return Array.isArray(value)
    if (option.kind === "icon") return value === "" || (typeof value === "string" && value in ICONS)
    return typeof value === "string" && option.values.includes(value)
}

export const optionValue = (option: CatalogOption, value: PartValue | undefined): PartValue =>
    value !== undefined && isKnownValue(option, value) ? value : option.fallback

export const optionValues = ({ options }: Pick<CatalogEntry, "options">, props: Record<string, PartValue>) =>
    Object.fromEntries(Object.entries(options).map(([name, option]) => [name, optionValue(option, props[name])]))

export const slotDirection = (slot: CatalogSlot, props: Record<string, PartValue>): Direction =>
    slot.direction === "own" ? (props.direction === "row" ? "row" : "column") : slot.direction
