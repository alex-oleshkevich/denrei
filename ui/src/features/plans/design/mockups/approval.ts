import type { PlanIssue } from "../../plans-data"

const MIN_WORD_LETTERS = 4

export const mockupCriterion = (key: string) => `Matches mockup ${key}`

export const matchesMockup = ({ criteria }: Pick<PlanIssue, "criteria">, key: string) =>
    criteria.includes(mockupCriterion(key))

export const criteriaWithout = ({ criteria }: Pick<PlanIssue, "criteria">, key: string) =>
    criteria.filter((text) => text !== mockupCriterion(key))

const wordsOf = (title: string) =>
    new Set(
        title
            .toLowerCase()
            .split(/[^\p{L}\p{N}]+/u)
            .filter((word) => word.length >= MIN_WORD_LETTERS),
    )

/** The issues that a screen most likely belongs to: the linked ones, or those that share the most words with its name. */
export function suggestedIssues(issues: readonly PlanIssue[], { key, name }: { key: string; name: string }): string[] {
    const linked = issues.filter((issue) => matchesMockup(issue, key))
    if (linked.length > 0) return linked.map(({ plan_item_id }) => plan_item_id)

    const words = wordsOf(name)
    const scores = issues.map(({ title }) => [...wordsOf(title)].filter((word) => words.has(word)).length)
    const best = Math.max(0, ...scores)
    return best === 0 ? [] : issues.filter((_, index) => scores[index] === best).map(({ plan_item_id }) => plan_item_id)
}
