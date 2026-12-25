import { type RefObject, useLayoutEffect, useRef, useState } from "react"
import type { Mockup } from "../../design/design-types"
import { type Box, boxIn } from "../../design/editor/measure"

const TEXT_LENGTH = 60

/** A part that opens a screen, and where it is on the one that is shown. */
export type Spot = { to_id: string; label: string; box: Box }

const isOnLayer = (element: Element) => element.closest("[data-layer]") !== null

/** Finds the parts that open a screen. The ref goes on a layer over the drawn screen. */
export function useSpots(screen: Mockup, screens: readonly Mockup[]): [RefObject<HTMLDivElement | null>, Spot[]] {
    const layer = useRef<HTMLDivElement>(null)
    const [spots, setSpots] = useState<Spot[]>([])

    // biome-ignore lint/correctness/useExhaustiveDependencies: another screen has other parts
    useLayoutEffect(() => {
        const frame = layer.current?.parentElement
        if (!frame) return
        const measure = () => {
            const parts = [...frame.querySelectorAll<HTMLElement>("[data-opens]")]
            // What lies on top comes last, so it takes the click.
            parts.sort((a, b) => Number(isOnLayer(a)) - Number(isOnLayer(b)))
            setSpots(
                parts.flatMap((part) => {
                    const target = screens.find(({ mockup_id }) => mockup_id === part.dataset.opens)
                    if (!target) return []
                    const text = part.textContent?.trim().slice(0, TEXT_LENGTH)
                    return {
                        to_id: target.mockup_id,
                        label: text ? `${text}, opens ${target.name}` : `Open ${target.name}`,
                        box: boxIn(frame, part.getBoundingClientRect()),
                    }
                }),
            )
        }
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(frame)
        return () => observer.disconnect()
    }, [screen, screens])

    return [layer, spots]
}
