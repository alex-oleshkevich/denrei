import { describe, expect, it } from "vitest"
import type { QuotaWindow, SessionSummary } from "./sessions-data"
import { contextLevel, costText, quotaLevel, rowUsageText, tokens } from "./usage-format"

const context = (percent: number) => ({ used_tokens: percent, window_tokens: 100 })
const fiveHour: QuotaWindow = { name: "5-hour", used_percent: 61, resets_at: null, state: "ok" }
const summary = (overrides: Partial<SessionSummary>) =>
    ({ cost_usd: null, tokens: null, ...overrides }) as SessionSummary

describe("tokens", () => {
    it("shortens counts", () => {
        expect(tokens(840)).toBe("840")
        expect(tokens(84_000)).toBe("84k")
        expect(tokens(1_234_567)).toBe("1.2M")
    })
})

describe("costText", () => {
    it("shows a dash for unknown, never $0.00", () => {
        expect(costText(null)).toBe("–")
        expect(costText(1.84)).toBe("$1.84")
        expect(costText(1240.18)).toBe("$1,240.18")
    })
})

describe("rowUsageText", () => {
    it("prefers the cost, then input plus output tokens, then nothing", () => {
        const counted = { input: 400_000, output: 12_000, cached_input: 1 }
        expect(rowUsageText(summary({ cost_usd: 1.84, tokens: counted }))).toBe("$1.84")
        expect(rowUsageText(summary({ tokens: counted }))).toBe("412k tokens")
        expect(rowUsageText(summary({}))).toBe("")
    })
})

describe("levels", () => {
    it("grades context at 79, 80 and 95 percent", () => {
        expect(contextLevel(context(79))).toBe("normal")
        expect(contextLevel(context(80))).toBe("warning")
        expect(contextLevel(context(95))).toBe("full")
    })

    it("grades quota by state and percent", () => {
        expect(quotaLevel({ ...fiveHour, state: "hit" })).toBe("full")
        expect(quotaLevel({ ...fiveHour, state: "warning", used_percent: null })).toBe("warning")
        expect(quotaLevel({ ...fiveHour, used_percent: 80 })).toBe("warning")
        expect(quotaLevel(fiveHour)).toBe("normal")
    })
})
