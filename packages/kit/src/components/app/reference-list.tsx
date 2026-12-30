import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { Lightbox } from "./lightbox"
import { ReferenceRow, type ReferenceRowActions, type ReferenceRowKind } from "./reference-row"

export type ReferenceListItem = {
    reference_id: string
    name: string
    kind: ReferenceRowKind
    href: string | undefined
    summary: string
}

export type ReferenceListProps<Item extends ReferenceListItem> = {
    label: string
    items: readonly Item[]
    onNameChange?: (reference_id: string, name: string) => void
    onSummaryChange?: (reference_id: string, summary: string) => void
    onRemove?: (item: Item) => void
    onItemActive?: (actions: ReferenceRowActions) => void
}

/** Files and links with their previews. Without a callback that action is not offered. */
export function ReferenceList<Item extends ReferenceListItem>({
    label,
    items,
    onNameChange,
    onSummaryChange,
    onRemove,
    onItemActive,
}: ReferenceListProps<Item>) {
    const list = useRef<HTMLUListElement>(null)
    const removedIndex = useRef<number>(undefined)
    const [lightbox, setLightbox] = useState<string | null>(null)
    const images = useMemo(
        () =>
            items.flatMap(({ kind, href, reference_id, name }) =>
                kind === "image" && href ? [{ id: reference_id, name, url: href }] : [],
            ),
        [items],
    )
    const lightboxIndex = lightbox === null ? -1 : images.findIndex((image) => image.id === lightbox)

    // The menu of a removed row is gone, so focus goes to the row that takes its place.
    // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the row is gone from the page
    useLayoutEffect(() => {
        if (removedIndex.current === undefined) return
        const menus = list.current?.querySelectorAll<HTMLElement>("[aria-haspopup=menu]") ?? []
        menus[Math.min(removedIndex.current, menus.length - 1)]?.focus()
        removedIndex.current = undefined
    }, [items])

    return (
        <>
            <ul ref={list} aria-label={label} className="flex flex-col divide-y divide-line-secondary">
                {items.map((item, index) => (
                    <ReferenceRow
                        key={item.reference_id}
                        name={item.name}
                        kind={item.kind}
                        url={item.href}
                        onActive={onItemActive}
                        summary={item.summary}
                        onPreview={() => setLightbox(item.reference_id)}
                        onNameChange={onNameChange && ((name) => onNameChange(item.reference_id, name))}
                        onSummaryChange={onSummaryChange && ((summary) => onSummaryChange(item.reference_id, summary))}
                        onRemove={
                            onRemove &&
                            (() => {
                                removedIndex.current = index
                                onRemove(item)
                            })
                        }
                    />
                ))}
            </ul>
            <Lightbox
                images={images}
                index={lightboxIndex < 0 ? null : lightboxIndex}
                onIndexChange={(index) => setLightbox(images[index]?.id ?? null)}
                onClose={() => setLightbox(null)}
            />
        </>
    )
}
