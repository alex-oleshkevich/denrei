import { type KeyboardEvent, memo, type ReactNode, type Ref } from "react"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import { Kbd } from "../ui/kbd"

const focusRing = "focus-visible:ring-2 focus-visible:ring-focus"

export type AnswerChoice = { id: string; label: string }

export type AnswerCardProps = {
    label: string
    title: ReactNode
    choices: readonly AnswerChoice[]
    onChoose: (choiceId: string) => void
    other?: { label: string; onSelect: () => void }
    note?: ReactNode
    disabled?: boolean
    ref?: Ref<HTMLElement>
}

export const AnswerCard = memo(function AnswerCard({
    label,
    title,
    choices,
    onChoose,
    other,
    note,
    disabled,
    ref,
}: AnswerCardProps) {
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (disabled || event.metaKey || event.ctrlKey || event.altKey) return
        const choice = choices[Number(event.key) - 1]
        if (choice) onChoose(choice.id)
    }

    return (
        <section
            ref={ref}
            aria-label={label}
            onKeyDown={onKeyDown}
            className="flex flex-col gap-2 rounded-card border border-line-secondary bg-panel p-card shadow-card"
        >
            <span className="text-fg-tertiary text-meta">{label}</span>
            <p className="text-body text-fg-primary">{title}</p>
            <div className="flex flex-wrap items-center gap-1.5">
                {choices.map((choice, index) => (
                    <Button
                        key={choice.id}
                        variant="outline"
                        disabled={disabled}
                        onClick={() => onChoose(choice.id)}
                        className={focusRing}
                    >
                        <Kbd>{index + 1}</Kbd>
                        {choice.label}
                    </Button>
                ))}
                {other && (
                    <Button
                        variant="ghost"
                        disabled={disabled}
                        onClick={other.onSelect}
                        className={cn("text-fg-tertiary", focusRing)}
                    >
                        {other.label}
                    </Button>
                )}
            </div>
            {note && <p className="text-fg-tertiary text-meta">{note}</p>}
        </section>
    )
})
