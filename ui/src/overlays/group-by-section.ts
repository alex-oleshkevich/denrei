export function groupBySection<T extends { section: string }>(items: readonly T[]): [string, T[]][] {
    const groups = new Map<string, T[]>()
    for (const item of items) groups.set(item.section, [...(groups.get(item.section) ?? []), item])
    return [...groups]
}
