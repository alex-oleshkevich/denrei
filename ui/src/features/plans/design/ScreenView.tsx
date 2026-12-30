import { type ThemeMode, ThemeScope } from "@denrei/kit/theme"
import { CircleHelp } from "lucide-react"
import { memo, type ReactNode } from "react"
import { catalogEntry, isKnownValue, optionValues } from "./catalog/catalog"
import type { CatalogEntry, Direction } from "./catalog/catalog-types"
import type { Mockup, Part, Parts, ScreenContent } from "./design-types"
import { sizeStyle } from "./editor/part-size"
import { directionIn, idsIn, isSameBranch, SCREEN_SLOT, type Slot } from "./editor/part-tree"
import { HtmlScreen } from "./mockups/HtmlScreen"
import { OFFERED, ownComponentOf, ownIdOf, partsOfCopy } from "./own-components"

export type ScreenViewProps = {
    content: ScreenContent
    /** The components of the project that parts can name. */
    components: readonly Mockup[]
    /** Names the screen for people who cannot see it. */
    title: string
    width: number
    minHeight?: number
    theme: ThemeMode
    /** Marks the empty places that a part can go in. */
    isEditing?: boolean
}

/** A still picture of a screen: nothing in it takes a click or focus. */
export const ScreenView = memo(function ScreenView({
    content,
    components,
    title,
    width,
    minHeight,
    theme,
    isEditing = false,
}: ScreenViewProps) {
    if (content.parts === null)
        return <HtmlScreen html={content.html} title={title} theme={theme} style={{ width, height: minHeight }} />

    return (
        <div role="img" aria-label={title}>
            {/* `contain` makes the screen the frame of everything `fixed` in it. */}
            <ThemeScope
                mode={theme}
                inert
                className="@container/panel flex select-none flex-col overflow-hidden contain-layout"
                style={{ width, minHeight }}
            >
                <SlotParts
                    parts={content.parts}
                    slot={SCREEN_SLOT}
                    components={components}
                    isEditing={isEditing}
                    trail={NO_TRAIL}
                />
            </ThemeScope>
        </div>
    )
})

const NO_TRAIL: readonly string[] = []

/** What a part keeps beside the options of the catalog. */
const PART_PROPS = new Set(["width", "height", OFFERED])

/** The stored options that the catalog cannot draw any more. */
const goneOptions = ({ options }: CatalogEntry, props: Part["props"]) =>
    Object.entries(props)
        .filter(([name, value]) => {
            const option = options[name]
            return !PART_PROPS.has(name) && !(option && isKnownValue(option, value))
        })
        .map(([name]) => `“${name}”`)

type SharedProps = {
    parts: Parts
    components: readonly Mockup[]
    isEditing: boolean
    /** The project components around the part, so that none is drawn inside itself. */
    trail: readonly string[]
}

type SlotPartsProps = SharedProps & { slot: Slot }

function SlotParts({ slot, ...shared }: SlotPartsProps) {
    const direction = directionIn(shared.parts, slot)
    return idsIn(shared.parts, slot).map((part_id) => (
        <PartView key={part_id} part_id={part_id} direction={direction} {...shared} />
    ))
}

type PartViewProps = SharedProps & {
    part_id: string
    direction: Direction
}

/** `parts` is new after every edit, but most parts in it are not. */
const isSamePart = ({ parts, ...before }: PartViewProps, { parts: nextParts, ...after }: PartViewProps) =>
    before.direction === after.direction &&
    before.components === after.components &&
    before.isEditing === after.isEditing &&
    before.trail === after.trail &&
    isSameBranch(parts, nextParts, after.part_id)

const PartView = memo(function PartView({ part_id, direction, ...shared }: PartViewProps) {
    const { parts, components, isEditing, trail } = shared
    const part = parts[part_id]
    if (!part) return null

    // The parts inside a project component belong to their copy, so they cannot be picked.
    const marks = { "data-part": trail.length === 0 ? part_id : undefined, "data-opens": part.opens_id }

    const component = ownComponentOf(part.type, components)
    if (component && !trail.includes(component.mockup_id)) {
        const copy = partsOfCopy(component, part.props)
        return (
            <div
                {...marks}
                style={sizeStyle(part.props, direction, { width: "fill" })}
                className="flex min-w-0 flex-col"
            >
                <SlotParts
                    parts={copy}
                    slot={SCREEN_SLOT}
                    components={components}
                    isEditing={false}
                    trail={[...trail, component.mockup_id]}
                />
            </div>
        )
    }

    const entry = catalogEntry(part.type)
    if (!entry)
        return (
            <span {...marks} className="self-start">
                <MissingPart
                    name={component?.name ?? (ownIdOf(part.type) ? "Component" : part.type)}
                    reason={component ? "It cannot be inside itself." : "This component is gone."}
                />
            </span>
        )

    const slots: Record<string, ReactNode> = {}
    for (const { name, label, isMarkedWhenEmpty } of entry.slots ?? []) {
        const slot = { parent: part_id, slot: name }
        if (idsIn(parts, slot).length > 0) slots[name] = <SlotParts slot={slot} {...shared} />
        else if (isEditing && isMarkedWhenEmpty) slots[name] = <EmptySlot name={name} label={label} />
    }

    const drawn = entry.render({
        values: optionValues(entry, part.props),
        slots,
        root: { ...marks, style: sizeStyle(part.props, direction, entry) },
    })
    const gone = goneOptions(entry, part.props)
    if (gone.length === 0) return drawn
    return (
        <>
            {drawn}
            <MissingPart name={entry.label} reason={`cannot show ${gone.join(", ")} any more.`} />
        </>
    )
}, isSamePart)

type MissingPartProps = { name: string; reason: string }

function MissingPart({ name, reason }: MissingPartProps) {
    return (
        <span className="flex max-w-full items-center gap-2 rounded-md border border-fg-quaternary border-dashed px-2.5 py-1.5 text-fg-secondary text-meta">
            <CircleHelp aria-hidden className="size-3.5 shrink-0" />
            <span className="wrap-anywhere">
                <span className="font-medium">{name}</span> {reason}
            </span>
        </span>
    )
}

type EmptySlotProps = { name: string; label: string }

function EmptySlot({ name, label }: EmptySlotProps) {
    return (
        <span
            data-empty-slot={name}
            className="grid min-h-9 min-w-16 flex-1 place-items-center rounded-md border border-line-secondary border-dashed px-2 text-fg-tertiary text-meta"
        >
            {label}
        </span>
    )
}
