import { RadioList } from "@denrei/kit/components/app/radio-list"
import { Button } from "@denrei/kit/components/ui/button"
import { Input } from "@denrei/kit/components/ui/input"
import { Kbd } from "@denrei/kit/components/ui/kbd"
import { toast } from "@denrei/kit/components/ui/toast"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { reportFailure } from "../use-plan-commands"
import { ANSWER_MAX_LENGTH, type RoundEnd, type RoundQuestion } from "./round-data"

const NOT_CHOSEN = -1

export type GrillCardProps = {
    questions: readonly RoundQuestion[]
    onAnswer: (question: RoundQuestion, answer: string) => Promise<unknown>
    /** `questions` is the round as the person saw it, with the answer just given. */
    onEnd: (end: RoundEnd, questions: readonly RoundQuestion[]) => Promise<unknown>
}

/** The questions of the agent, one at a time. It opens at the first one without an answer. */
export function GrillCard({ questions, onAnswer, onEnd }: GrillCardProps) {
    const [shownId, setShownId] = useState<string>()
    // The answer of each question as this person last saw or gave it. One that was not shown yet counts from the first load.
    const seen = useRef(new Map<string, string | null>())
    const question =
        questions.find(({ plan_item_id }) => plan_item_id === shownId) ??
        questions.find(({ answer }) => answer === null) ??
        questions.at(-1)
    useEffect(() => {
        for (const { plan_item_id: id, answer } of questions) if (!seen.current.has(id)) seen.current.set(id, answer)
        if (question) seen.current.set(question.plan_item_id, question.answer)
    }, [question, questions])
    if (!question) return null

    const index = questions.indexOf(question)
    const [before, after] = [questions[index - 1], questions[index + 1]]
    const { plan_item_id, options } = question

    const answerIt = async (asked: RoundQuestion, answer: string) => {
        await onAnswer(asked, answer)
        seen.current.set(asked.plan_item_id, answer)
    }
    const end = async (how: RoundEnd, answer: string) => {
        const changed = questions.find(({ plan_item_id: id, answer: now }) => {
            return id !== plan_item_id && seen.current.get(id) !== now
        })
        if (changed) {
            setShownId(changed.plan_item_id)
            toast.add({ title: "Someone changed this answer. Look at it again." })
            return
        }
        await onEnd(
            how,
            questions.map((other) => (other === question && answer ? { ...question, answer } : other)),
        )
    }

    return (
        <QuestionForm
            // A choice belongs to the options it was made from.
            key={JSON.stringify([plan_item_id, question.question, options])}
            question={question}
            hasAnswers={questions.some(({ answer }) => answer !== null)}
            onAnswer={answerIt}
            onBack={before && (() => setShownId(before.plan_item_id))}
            onNext={after && (() => setShownId(after.plan_item_id))}
            onEnd={end}
        />
    )
}

type QuestionFormProps = Pick<GrillCardProps, "onAnswer"> & {
    question: RoundQuestion
    /** Some question of the round has an answer already. */
    hasAnswers: boolean
    onBack?: () => void
    /** Nothing for the last question, which ends the round. */
    onNext?: () => void
    onEnd: (how: RoundEnd, answer: string) => Promise<unknown>
}

function QuestionForm({ question, hasAnswers, onAnswer, onBack, onNext, onEnd }: QuestionFormProps) {
    const { options, recommended } = question
    const saved = question.answer ?? ""
    const savedChoice = options.findIndex(({ label }) => label === saved)
    // Until the person picks something, the card shows the saved answer, also one that a colleague just gave.
    const [picked, setPicked] = useState<{ choice: number; text: string }>()
    const { choice, text } = picked ?? { choice: savedChoice, text: savedChoice === NOT_CHOSEN ? saved : "" }
    const setChoice = (index: number) => setPicked({ choice: index, text })
    const [isSaving, setSaving] = useState(false)
    const form = useRef<HTMLFormElement>(null)
    const answer = options[choice]?.label ?? text.trim()
    // An open question can stay open. An answer that was given can only be replaced.
    const canGoOn = answer !== "" || (saved === "" && (onNext !== undefined || hasAnswers))

    // The keys work at once, but the card takes nobody away from what they are typing.
    useEffect(() => {
        const active = document.activeElement
        const isEmptyMessage =
            active instanceof HTMLTextAreaElement &&
            active.value === "" &&
            form.current?.closest("[data-keys-pass]")?.contains(active)
        if (active === document.body || isEmptyMessage) form.current?.focus({ preventScroll: true })
    }, [])

    /** The answer is saved before anything else happens, so a failure keeps the person on this question. */
    const saveAnd = (then: () => unknown) => {
        if (isSaving) return
        setSaving(true)
        const save = async () => {
            if (answer && answer !== saved) await onAnswer(question, answer)
            await then()
        }
        save()
            .catch(reportFailure)
            .finally(() => setSaving(false))
    }
    const goOn = () => {
        if (canGoOn) saveAnd(onNext ?? (() => onEnd("answered", answer)))
    }
    const goBack = onBack && (() => saveAnd(onBack))
    const acceptAll = () => saveAnd(() => onEnd("recommended", answer))
    const draft = () => saveAnd(() => onEnd("draft", answer))
    usePageCommandContext({
        planRound: { isLast: !onNext, goOn: canGoOn ? goOn : undefined, goBack, acceptAll, draft },
    })

    const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
        const { key, target } = event
        // The text field takes digits as text, and a button takes Enter itself.
        if (!(target instanceof HTMLElement) || target.matches("input, button")) return
        if (event.metaKey || event.ctrlKey || event.altKey) return
        const index = Number(key) - 1
        if (options[index]) setChoice(index)
        else if (key === "Enter") goOn()
        else return
        event.preventDefault()
    }

    return (
        <form
            ref={form}
            aria-label="Question from the agent"
            tabIndex={-1}
            onKeyDown={onKeyDown}
            onSubmit={(event) => {
                event.preventDefault()
                goOn()
            }}
            className="flex max-h-[50svh] flex-col gap-card-gap rounded-card border border-line-secondary bg-panel p-card shadow-card outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
            <div className="-m-1 flex min-h-0 flex-col gap-card-gap overflow-y-auto p-1">
                <p className="wrap-anywhere whitespace-pre-wrap text-body text-fg-primary">{question.question}</p>
                <RadioList
                    label={question.question}
                    value={String(choice)}
                    options={options.map(({ label, hint }, index) => ({
                        value: String(index),
                        label: (
                            <span className="flex flex-wrap items-center gap-x-2">
                                <Kbd className="max-md:hidden">{index + 1}</Kbd>
                                <span className="min-w-0">{label}</span>
                                {index === recommended && (
                                    <span className="text-fg-secondary text-meta">Recommended</span>
                                )}
                            </span>
                        ),
                        description: hint,
                    }))}
                    onChange={(value) => setChoice(Number(value))}
                />
                <Input
                    aria-label="Your own answer"
                    placeholder="Or write your own answer"
                    maxLength={ANSWER_MAX_LENGTH}
                    value={text}
                    onChange={(event) => setPicked({ choice: NOT_CHOSEN, text: event.target.value })}
                />
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
                {goBack && (
                    <Button variant="outline" size="sm" className="max-md:h-touch" onClick={goBack}>
                        Back
                    </Button>
                )}
                <Button
                    type="submit"
                    size="sm"
                    className="max-md:h-touch"
                    disabled={!canGoOn || isSaving}
                    focusableWhenDisabled={isSaving}
                >
                    {onNext ? "Next" : "Send answers"}
                </Button>
                <Button variant="ghost" size="sm" className="max-md:h-touch" onClick={acceptAll}>
                    Accept all recommended
                </Button>
                <Button variant="ghost" size="sm" className="max-md:h-touch" onClick={draft}>
                    Enough, draft it
                </Button>
            </div>
        </form>
    )
}
