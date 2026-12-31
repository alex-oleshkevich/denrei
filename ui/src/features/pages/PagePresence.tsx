import { AvatarStack } from "@denrei/kit/components/app/avatar-stack"
import { Person, type PersonData } from "@denrei/kit/components/app/people"
import { Button } from "@denrei/kit/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@denrei/kit/components/ui/popover"
import { memo } from "react"

type PresentPerson = PersonData & { id: string }

export type PagePresenceProps = { people: readonly PresentPerson[] }

const presenceLabel = ([first, ...others]: readonly PresentPerson[]) =>
    others.length === 0
        ? `${first?.name} is on this page`
        : `${first?.name} and ${others.length} ${others.length === 1 ? "other" : "others"} are on this page`

export const PagePresence = memo(function PagePresence({ people }: PagePresenceProps) {
    if (people.length === 0) return null

    return (
        <Popover>
            <PopoverTrigger
                render={
                    <Button variant="ghost" className="px-1.5">
                        <span className="sr-only">{presenceLabel(people)}</span>
                        <span aria-hidden className="flex @max-md/panel:hidden">
                            <AvatarStack people={people} max={3} />
                        </span>
                        <span aria-hidden className="flex @md/panel:hidden">
                            <AvatarStack people={people} max={1} />
                        </span>
                    </Button>
                }
            />
            <PopoverContent align="end" aria-label="People on this page" className="w-64 gap-0 p-1">
                <ul>
                    {people.map((person) => (
                        <li key={person.id} className="flex items-center gap-2 px-2 py-1.5 text-fg-primary text-ui">
                            <Person person={person} size={20} />
                            <span className="truncate">{person.name}</span>
                        </li>
                    ))}
                </ul>
            </PopoverContent>
        </Popover>
    )
})
