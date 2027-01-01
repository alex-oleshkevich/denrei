import { TextField } from "@denrei/kit/components/app/auth-fields"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { useId, useRef, useState } from "react"
import { apiErrorMessage } from "@/lib/api"
import { catalogEntry } from "../catalog/catalog"
import type { Mockup, Parts } from "../design-types"
import { MOCKUP_NAME_MAX_LENGTH } from "../mockups/mockups-data"
import { OFFERED } from "../own-components"
import type { Piece } from "./part-changes"
import { partLabel } from "./part-text"
import { pathTo } from "./part-tree"

const DIALOG_WIDTH_PX = 460

export type MakeComponentDialogProps = {
    /** The parts that become the component. */
    piece: Piece
    components: readonly Mockup[]
    onMake: (name: string, parts: Parts) => Promise<void>
    onClose: () => void
}

type Offer = { id: string; part_id: string; name: string; label: string; isText: boolean }
type OfferGroup = { part_id: string; label: string; offers: Offer[] }

/** Everything in the parts that a copy could change on its own. */
const offerGroups = ({ parts }: Piece, components: readonly Mockup[]): OfferGroup[] =>
    Object.entries(parts)
        .sort(([a], [b]) => pathTo(parts, a).length - pathTo(parts, b).length)
        .map(([part_id, part]) => ({
            part_id,
            label: partLabel(part, components),
            offers: Object.entries(catalogEntry(part.type)?.options ?? {}).map(([name, option]) => ({
                id: `${part_id}.${name}`,
                part_id,
                name,
                label: option.label,
                isText: option.kind === "text" && part.props[name] !== "",
            })),
        }))
        .filter(({ offers }) => offers.length > 0)

function withOffered(parts: Parts, offers: readonly Offer[]): Parts {
    const next = { ...parts }
    for (const [part_id, part] of Object.entries(parts)) {
        const names = offers.filter((offer) => offer.part_id === part_id).map(({ name }) => name)
        const { [OFFERED]: _, ...props } = part.props
        next[part_id] = { ...part, props: names.length > 0 ? { ...props, [OFFERED]: names } : props }
    }
    return next
}

export function MakeComponentDialog({ piece, components, onMake, onClose }: MakeComponentDialogProps) {
    const [groups] = useState(() => offerGroups(piece, components))
    const offers = groups.flatMap((group) => group.offers)
    const [name, setName] = useState("")
    const [chosen, setChosen] = useState(() => new Set(offers.filter(({ isText }) => isText).map(({ id }) => id)))
    const [isSaving, setSaving] = useState(false)
    const [error, setError] = useState<string>()
    const field = useRef<HTMLInputElement>(null)
    const titleId = useId()

    const toggle = (id: string) => {
        const next = new Set(chosen)
        if (!next.delete(id)) next.add(id)
        setChosen(next)
    }
    const make = async () => {
        setSaving(true)
        try {
            await onMake(
                name.trim(),
                withOffered(
                    piece.parts,
                    offers.filter(({ id }) => chosen.has(id)),
                ),
            )
            onClose()
        } catch (failure) {
            setError(apiErrorMessage(failure))
            setSaving(false)
        }
    }

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title="Make component"
            description="The project keeps it, and every copy changes with it."
            width={DIALOG_WIDTH_PX}
            initialFocus={field}
            onSubmit={() => void make()}
            primary={{ label: "Make component", disabled: !name.trim() || isSaving }}
        >
            <TextField
                ref={field}
                label="Name"
                placeholder="Delivery row"
                value={name}
                error={error}
                maxLength={MOCKUP_NAME_MAX_LENGTH}
                autoComplete="off"
                onChange={(event) => setName(event.target.value)}
            />
            <section aria-labelledby={titleId} className="flex flex-col gap-3">
                <h3 id={titleId} className="font-medium text-fg-secondary text-meta">
                    What each copy can change
                </h3>
                {groups.map(({ part_id, label, offers: shown }) => (
                    <fieldset key={part_id} className="flex min-w-0 flex-col gap-1">
                        <legend className="truncate pb-1 text-fg-tertiary text-meta">{label}</legend>
                        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                            {shown.map((offer) => (
                                <label
                                    key={offer.id}
                                    className="press-row flex min-h-6 items-center gap-2 text-fg-secondary text-ui"
                                >
                                    <input
                                        type="checkbox"
                                        data-row-target=""
                                        checked={chosen.has(offer.id)}
                                        onChange={() => toggle(offer.id)}
                                        className="size-3.5 accent-primary"
                                    />
                                    {offer.label}
                                </label>
                            ))}
                        </div>
                    </fieldset>
                ))}
            </section>
        </DialogShell>
    )
}
