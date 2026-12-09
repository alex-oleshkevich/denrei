import type { EmojiData } from "frimousse"

export const MAX_EMOJI_VERSION = 15

const EXCLUDED_GROUP_KEY = "component"

type EmojibaseEmoji = { emoji: string; label: string; tags?: string[]; group?: number; version: number }
type EmojibaseMessages = {
    groups: { key: string; message: string; order: number }[]
    skinTones: { key: string; message: string }[]
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export function mapEmojiData(emojis: EmojibaseEmoji[], messages: EmojibaseMessages): EmojiData {
    const categories = messages.groups.filter(({ key }) => key !== EXCLUDED_GROUP_KEY)
    const groups = new Set(categories.map(({ order }) => order))
    return {
        locale: "en",
        emojis: emojis.flatMap(({ emoji, label, tags, group, version }) =>
            group === undefined || !groups.has(group) || version > MAX_EMOJI_VERSION
                ? []
                : [{ emoji, category: group, label: capitalize(label), tags: tags ?? [], version }],
        ),
        categories: categories.map(({ order, message }) => ({ index: order, label: capitalize(message) })),
        skinTones: Object.fromEntries(
            messages.skinTones.map(({ key, message }) => [key, capitalize(message)]),
        ) as EmojiData["skinTones"],
    }
}

let memo: Promise<EmojiData> | undefined

export function resolveEmojiData(): Promise<EmojiData> {
    memo ??= Promise.all([import("emojibase-data/en/data.json"), import("emojibase-data/en/messages.json")]).then(
        ([data, messages]) => mapEmojiData(data.default as EmojibaseEmoji[], messages.default as EmojibaseMessages),
    )
    return memo
}
