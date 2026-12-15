import { describe, expect, it } from "vitest"
import { HUES, hueFor } from "./initial-mark"

const SAMPLE_SIZE = 1000

describe("hueFor", () => {
    it("gives the same hue for the same id", () => {
        const id = crypto.randomUUID()

        expect(hueFor(id)).toBe(hueFor(id))
    })

    it("reaches every hue across random ids", () => {
        const hues = new Set(Array.from({ length: SAMPLE_SIZE }, () => hueFor(crypto.randomUUID())))

        expect([...hues].sort()).toEqual([...HUES].sort())
    })
})
