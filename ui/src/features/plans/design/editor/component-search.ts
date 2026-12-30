import { Component as ComponentIcon, type LucideIcon } from "lucide-react"
import { CATALOG } from "../catalog/catalog"
import { GROUPS } from "../catalog/catalog-types"
import type { Mockup } from "../design-types"
import { ownType } from "../own-components"

const OWN_GROUP = "This project"
export const CHOICE_GROUPS = [OWN_GROUP, ...GROUPS] as const

export type ComponentChoice = {
    type: string
    label: string
    icon: LucideIcon
    keywords: string
    group: (typeof CHOICE_GROUPS)[number]
    /** Only for a component that the project made. */
    own?: Mockup
}

/** Everything that can be added, the components of the project first. */
export const componentChoices = (components: readonly Mockup[]): ComponentChoice[] => [
    ...components.map((own) => ({
        type: ownType(own.mockup_id),
        label: own.name,
        icon: ComponentIcon,
        keywords: own.source_path ?? "",
        group: OWN_GROUP as ComponentChoice["group"],
        own,
    })),
    ...GROUPS.flatMap((group) =>
        CATALOG.filter((entry) => entry.group === group).map(({ type, label, icon, keywords = "" }) => ({
            type,
            label,
            icon,
            keywords,
            group,
        })),
    ),
]

export function searchChoices(choices: readonly ComponentChoice[], search: string) {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean)
    const found = choices.filter(({ label, keywords, group }) => {
        const text = `${label} ${keywords} ${group}`.toLowerCase()
        return words.every((word) => text.includes(word))
    })
    const needle = search.trim().toLowerCase()
    /** A name that starts with the words, then one that has them, then the rest. */
    const rank = ({ label }: ComponentChoice) => {
        const at = label.toLowerCase().indexOf(needle)
        return at === 0 ? 0 : at > 0 ? 1 : 2
    }
    // The best match comes first, because Enter adds it.
    return words.length === 0 ? found : found.sort((a, b) => rank(a) - rank(b) || a.label.length - b.label.length)
}
