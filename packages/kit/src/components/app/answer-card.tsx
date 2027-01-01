import { type KeyboardEvent, memo, type ReactNode, useState } from "react"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import { Kbd } from "../ui/kbd"

const buttonClass =
    "h-auto min-h-8 max-w-full whitespace-normal wrap-anywhere py-1 text-left focus-visible:ring-2 focus-visible:ring-focus data-disabled:pointer-events-none data-disabled:border-line-secondary data-disabled:bg-transparent data-disabled:text-fg-secondary disabled:opacity-100"

export type AnswerChoice = { id: string; label: string; hint?: string | null; isRecommended?: boolean }

export type AnswerCardProps = {
    label: string
    title: ReactNode
    choices: readonly AnswerChoice[]
    onChoose: (choiceId: string) => Promise<unknown> | undefined
    onChooseMany?: (choiceIds: string[]) => Promise<unknown> | undefined
    note?: ReactNode
    disabled?: boolean
}

export const AnswerCard = memo(function AnswerCard({
    label,
    title,
    choices,
    onChoose,
    onChooseMany,
    note,
    disabled,
}: AnswerCardProps) {
    const [isAnswering, setAnswering] = useState(false)
    const [selected, setSelected] = useState<string[]>([])
    const isDisabled = disabled || isAnswering
    const hasHints = choices.some((choice) => choice.hint)

    const choose = (choiceId: string) => {
        if (onChooseMany) {
            setSelected((current) =>
                current.includes(choiceId) ? current.filter((id) => id !== choiceId) : [...current, choiceId],
            )
            return
        }
        setAnswering(true)
        Promise.resolve(onChoose(choiceId))
            .catch(() => undefined)
            .finally(() => setAnswering(false))
    }

    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (isDisabled || event.metaKey || event.ctrlKey || event.altKey) return
        const choice = choices[Number(event.key) - 1]
        if (choice) choose(choice.id)
    }

    return (
        <section
            aria-label={label}
            data-answer-card
            onKeyDown={onKeyDown}
            className="flex flex-col gap-card-gap rounded-card border border-line-secondary bg-panel p-card shadow-card"
        >
            <span className="text-fg-secondary text-meta">{label}</span>
            <p className="wrap-anywhere whitespace-pre-wrap text-body text-fg-primary">{title}</p>
            {choices.length > 0 && (
                <div className={cn("flex gap-2", hasHints ? "flex-col items-stretch" : "flex-wrap items-center")}>
                    {choices.map((choice, index) => (
                        <Button
                            key={choice.id}
                            variant={selected.includes(choice.id) ? "secondary" : "outline"}
                            aria-pressed={onChooseMany ? selected.includes(choice.id) : undefined}
                            disabled={isDisabled}
                            focusableWhenDisabled={isAnswering}
                            onClick={() => choose(choice.id)}
                            className={cn(buttonClass, hasHints && "justify-start")}
                        >
                            <Kbd className="max-md:hidden">{index + 1}</Kbd>
                            <span className="flex min-w-0 flex-col">
                                <span>
                                    {choice.label}
                                    {choice.isRecommended && (
                                        <span className="font-normal text-fg-secondary text-meta"> · Recommended</span>
                                    )}
                                </span>
                                {choice.hint && (
                                    <span className="font-normal text-fg-secondary text-meta">{choice.hint}</span>
                                )}
                            </span>
                        </Button>
                    ))}
                </div>
            )}
            {onChooseMany && choices.length > 0 && (
                <Button
                    disabled={isDisabled || selected.length === 0}
                    onClick={() => {
                        setAnswering(true)
                        Promise.resolve(onChooseMany(selected))
                            .catch(() => undefined)
                            .finally(() => setAnswering(false))
                    }}
                >
                    Submit answer
                </Button>
            )}
            {note && <p className="text-fg-secondary text-meta">{note}</p>}
        </section>
    )
})
