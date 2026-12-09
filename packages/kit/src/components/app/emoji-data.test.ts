import { describe, expect, it } from "vitest"
import { MAX_EMOJI_VERSION, resolveEmojiData } from "./emoji-data"

describe("resolveEmojiData", () => {
    it("drops the component group and entries without a group", async () => {
        const { emojis, categories } = await resolveEmojiData()
        const indexes = categories.map(({ index }) => index)

        expect(categories.map(({ label }) => label)).not.toContain("Components")
        expect(emojis.every(({ category }) => indexes.includes(category))).toBe(true)
        expect(emojis.map(({ label }) => label)).not.toContain("Regional indicator A")
    })

    it("keeps versions up to the maximum", async () => {
        const { emojis } = await resolveEmojiData()

        expect(Math.max(...emojis.map(({ version }) => version))).toBeLessThanOrEqual(MAX_EMOJI_VERSION)
        expect(emojis.length).toBeGreaterThan(1500)
    })

    it("keeps labels and tags", async () => {
        const { emojis } = await resolveEmojiData()
        const rocket = emojis.find(({ emoji }) => emoji === "🚀")

        expect(rocket?.label).toBe("Rocket")
        expect(rocket?.tags).toContain("space")
    })

    it("resolves once", async () => {
        expect(resolveEmojiData()).toBe(resolveEmojiData())
    })
})
