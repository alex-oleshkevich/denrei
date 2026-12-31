import { hueFor } from "@denrei/kit/components/app/initial-mark"
import { Person } from "@denrei/kit/components/app/people"
import { Popover, PopoverContent, PopoverTrigger } from "@denrei/kit/components/ui/popover"
import { cn } from "@denrei/kit/lib/utils"
import { Check, Plus } from "lucide-react"
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { Mockup } from "../design-types"
import { type CommentActions, CommentCard } from "./CommentCard"
import { CommentForm } from "./CommentForm"
import { type CommentPlace, commentPlaceAt, commentPosition, isPartGone, SCREEN_CENTER } from "./comment-places"
import { useLongPress } from "./use-long-press"

const AVATAR_SIZE = 20
const LOST_PIN_STEP = 0.06
/** From here to the right edge of the screen, from 0 to 1, a pin points the other way to stay on it. */
const RIGHT_EDGE = 0.9

// The canvas leaves elements with these two classes alone.
const pinClass =
    "nodrag nopan pointer-events-auto absolute grid place-items-center rounded-full border border-line-primary bg-popover p-1 shadow-medium outline-none [scale:var(--pin-scale)] focus-visible:ring-2 focus-visible:ring-focus aria-expanded:ring-2 aria-expanded:ring-focus pointer-coarse:after:absolute pointer-coarse:after:-inset-2"

type Position = { x: number; y: number }

type Draft = { comment_id: string; place: CommentPlace; position: Position }

const placed = ({ x, y }: Position) => ({
    className: cn(
        pinClass,
        x > RIGHT_EDGE
            ? "origin-bottom-right rounded-br-none [translate:-100%_-100%]"
            : "origin-bottom-left rounded-bl-none [translate:0_-100%]",
    ),
    style: { left: `${x * 100}%`, top: `${y * 100}%` },
})

/** The pin of a deleted comment is gone, and then the layer keeps focus near. */
const pinOf = (layer: HTMLElement | null, comment_id: string) =>
    layer?.querySelector<HTMLElement>(`[data-comment="${comment_id}"]`) ?? layer

export type CommentPinsProps = {
    mockup: Mockup
    actions: CommentActions
    /** How large the screen is drawn. Pins keep their own size. */
    zoom: number
    /** The next click says where a new comment goes. */
    isPlacing: boolean
    onPlacingEnd: () => void
    /** The comment that a list beside the screen points at. */
    activeId?: string
}

/** Lies over a screen: put it in a positioned box together with `ScreenView`. */
export function CommentPins({ mockup, actions, zoom, isPlacing, onPlacingEnd, activeId }: CommentPinsProps) {
    const { mockup_id, comments, content } = mockup
    const layer = useRef<HTMLDivElement>(null)
    const placeButton = useRef<HTMLButtonElement>(null)
    const [positions, setPositions] = useState<Record<string, Position>>({})
    const [draft, setDraft] = useState<Draft>()
    const lastDraftId = useRef<string>(undefined)
    const [openId, setOpenId] = useState<string>()

    // biome-ignore lint/correctness/useExhaustiveDependencies: new content moves the parts that pins are on
    useLayoutEffect(() => {
        const screen = layer.current?.parentElement
        if (!screen || comments.length === 0) return
        const measure = () =>
            setPositions(
                Object.fromEntries(comments.map((comment) => [comment.comment_id, commentPosition(screen, comment)])),
            )
        measure()
        const observer = new ResizeObserver(measure)
        for (const part of screen.querySelectorAll("[data-part]")) observer.observe(part)
        return () => observer.disconnect()
    }, [comments, content])

    // The form is gone at once, so its popover gives the focus to nothing.
    useLayoutEffect(() => {
        const last_id = lastDraftId.current
        lastDraftId.current = draft?.comment_id
        if (!draft && last_id && document.activeElement === document.body)
            pinOf(layer.current, last_id)?.focus({ preventScroll: true })
    }, [draft])

    useEffect(() => {
        if (isPlacing) placeButton.current?.focus({ preventScroll: true })
    }, [isPlacing])

    const startDraft = (placeOn: (screen: Element) => CommentPlace) => {
        const screen = layer.current?.parentElement
        if (!screen) return
        const place = placeOn(screen)
        onPlacingEnd()
        setOpenId(undefined)
        setDraft({ comment_id: crypto.randomUUID(), place, position: commentPosition(screen, place) })
    }
    useLongPress(layer, (clientX, clientY) => startDraft((screen) => commentPlaceAt(screen, content, clientX, clientY)))

    const saveDraft = async ({ comment_id, place }: Draft, body: string) => {
        const isSaved = await actions.addComment(mockup_id, { comment_id, ...place, body })
        if (!isSaved) setDraft((next) => next ?? draft)
        return isSaved
    }
    const draftPin = draft && placed(draft.position)
    const lost = comments.filter((comment) => isPartGone(mockup, comment))

    return (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset is for fields, and this holds pins
        <div
            ref={layer}
            tabIndex={-1}
            role="group"
            aria-label={`Comments on ${mockup.name}`}
            className="pointer-events-none absolute inset-0 z-10 outline-none"
            style={{ "--pin-scale": 1 / zoom } as CSSProperties}
        >
            {isPlacing && (
                <button
                    ref={placeButton}
                    type="button"
                    aria-label="Choose a place for the comment. Enter puts it in the middle."
                    className="nodrag nopan pointer-events-auto absolute inset-0 cursor-crosshair rounded-[inherit] outline-2 outline-primary outline-dashed"
                    onClick={({ detail, clientX, clientY }) =>
                        startDraft((screen) =>
                            detail === 0 ? SCREEN_CENTER : commentPlaceAt(screen, content, clientX, clientY),
                        )
                    }
                    onKeyDown={(event) => {
                        if (event.key !== "Escape") return
                        event.stopPropagation()
                        onPlacingEnd()
                        layer.current?.focus()
                    }}
                />
            )}
            {comments.map((comment) => {
                const { comment_id, author, is_resolved } = comment
                // Its form is still open until the server has it.
                if (comment_id === draft?.comment_id) return null
                const { className, style } = placed(
                    lost.includes(comment)
                        ? { x: 1, y: LOST_PIN_STEP * (lost.indexOf(comment) + 1) }
                        : (positions[comment_id] ?? comment),
                )
                return (
                    <Popover
                        key={comment_id}
                        open={openId === comment_id}
                        onOpenChange={(isOpen) => setOpenId(isOpen ? comment_id : undefined)}
                    >
                        <PopoverTrigger
                            data-comment={comment_id}
                            className={cn(
                                "press-shrink",
                                className,
                                comment_id === activeId && "z-10 ring-2 ring-focus",
                            )}
                            style={style}
                        >
                            <span className="sr-only">
                                Comment by {author.name}
                                {is_resolved && ", resolved"}
                            </span>
                            {is_resolved ? (
                                <Check aria-hidden className="m-0.5 size-4 text-hue-green-solid" />
                            ) : (
                                <span aria-hidden>
                                    <Person
                                        person={{ name: author.name, hue: hueFor(author.user_id) }}
                                        size={AVATAR_SIZE}
                                    />
                                </span>
                            )}
                        </PopoverTrigger>
                        <PopoverContent
                            align="start"
                            className="max-h-(--available-height) overflow-y-auto"
                            aria-label={`Comment by ${author.name}`}
                            finalFocus={() => pinOf(layer.current, comment_id)}
                        >
                            <div data-keys-pass>
                                <CommentCard mockup={mockup} comment={comment} actions={actions} isActive />
                            </div>
                        </PopoverContent>
                    </Popover>
                )
            })}
            {draftPin && (
                <Popover key={draft.comment_id} open onOpenChange={(isOpen) => !isOpen && setDraft(undefined)}>
                    <PopoverTrigger
                        aria-label="New comment"
                        className={cn(draftPin.className, "bg-brand text-brand-foreground")}
                        style={draftPin.style}
                    >
                        <Plus aria-hidden className="m-0.5 size-4" />
                    </PopoverTrigger>
                    <PopoverContent align="start" aria-label="New comment" finalFocus={false}>
                        <CommentForm
                            comment_id={draft.comment_id}
                            saveLabel="Comment"
                            onSave={(body) => saveDraft(draft, body)}
                            onClose={() => setDraft((current) => (current === draft ? undefined : current))}
                        />
                    </PopoverContent>
                </Popover>
            )}
        </div>
    )
}
