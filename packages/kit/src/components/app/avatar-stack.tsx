import { memo } from "react"
import { Person, type PersonData } from "./people"

export type AvatarStackProps = { people: readonly (PersonData & { id: string })[]; max: number }

/** Overlapping avatars; the people past `max` collapse into a "+N" avatar. */
export const AvatarStack = memo(function AvatarStack({ people, max }: AvatarStackProps) {
    const shown = people.slice(0, max)
    const rest = people.length - shown.length

    return (
        <span className="flex items-center -space-x-0.5">
            {shown.map((person) => (
                <Person key={person.id} person={person} size={24} className="rounded-full ring-2 ring-panel" />
            ))}
            {rest > 0 && (
                <span
                    role="img"
                    aria-label={`${rest} more`}
                    className="relative grid size-6 place-items-center rounded-full bg-band font-medium text-fg-secondary text-meta ring-2 ring-panel"
                >
                    +{rest}
                </span>
            )}
        </span>
    )
})
