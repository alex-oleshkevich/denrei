import { commandScore } from "@denrei/kit/lib/command-score"

export type RankableItem = { title: string; keywords?: readonly string[] }

const PREFIX_BONUS = 1

export function rankItems<T extends RankableItem>(items: readonly T[], query: string): T[] {
    const needle = query.trim().toLowerCase()
    if (needle === "") return [...items]
    return items
        .map((item) => {
            const prefix = item.title.toLowerCase().startsWith(needle) ? PREFIX_BONUS : 0
            return { item, score: commandScore(item.title, query, [...(item.keywords ?? [])]) + prefix }
        })
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score)
        .map(({ item }) => item)
}
