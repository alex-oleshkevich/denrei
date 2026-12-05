export const MAX_NAME_LENGTH = 64
export const MAX_KEY_LENGTH = 5
const SINGLE_WORD_KEY_LENGTH = 3

export const KEY_PATTERN = /^[A-Z][A-Z0-9]{1,4}$/

export const sanitizeKey = (key: string) =>
    key
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .slice(0, MAX_KEY_LENGTH)

export function suggestKey(name: string): string {
    const words = name.toUpperCase().match(/[A-Z0-9]+/g) ?? []
    const key =
        words.length > 1 ? words.map((word) => word[0]).join("") : (words[0] ?? "").slice(0, SINGLE_WORD_KEY_LENGTH)
    return key.slice(0, MAX_KEY_LENGTH)
}
