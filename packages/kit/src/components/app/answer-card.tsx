import { type KeyboardEvent, memo, type ReactNode, useState } from "react"
import { Button } from "../ui/button"
import { Kbd } from "../ui/kbd"

const buttonClass =
    "h-auto min-h-8 max-w-full whitespace-normal wrap-anywhere py-1 text-left focus-visible:ring-2 focus-visible:ring-focus data-disabled:pointer-events-none data-disabled:border-line-secondary data-disabled:bg-transparent data-disabled:text-fg-secondary disabled:opacity-100"

export type AnswerChoice = { id: string; label: string }

export type AnswerCardProps = {
    label: string
    title: ReactNode
    choices: readonly AnswerChoice[]
    onChoose: (choiceId: string) => Promise<unknown> | undefined
    note?: ReactNode
    disabled?: boolean
}

export const AnswerCard = memo(function AnswerCard({
    label,
    title,
    choices,
    onChoose,
    note,
    disabled,
}: AnswerCardProps) {
    const [isAnswering, setAnswering] = useState(false)
    const isDisabled = disabled || isAnswering

    const choose = (choiceId: string) => {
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
            onKeyDown={onKeyDown}
            className="flex flex-col gap-card-gap rounded-card border border-line-secondary bg-panel p-card shadow-card"
        >
            <span className="text-fg-secondary text-meta">{label}</span>
            <p className="wrap-anywhere whitespace-pre-wrap text-body text-fg-primary">{title}</p>
            <div className="flex flex-wrap items-center gap-2">
                {choices.map((choice, index) => (
                    <Button
                        key={choice.id}
                        variant="outline"
                        disabled={isDisabled}
                        focusableWhenDisabled={isAnswering}
                        onClick={() => choose(choice.id)}
                        className={buttonClass}
                    >
                        <Kbd className="max-md:hidden">{index + 1}</Kbd>
                        {choice.label}
                    </Button>
                ))}
            </div>
            {note && <p className="text-fg-secondary text-meta">{note}</p>}
        </section>
    )
})
