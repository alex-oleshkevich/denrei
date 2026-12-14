import { expect, test } from "vitest"
import { commands } from "@/commands"
import { rankItems } from "./rank-items"

// GIVEN one group with "Change status…", "Go to settings", "Set epic…" and "Set parent…"
// WHEN the items are ranked for "set"
// THEN titles that start with it come first and "Change status…" is dropped
test("a title that starts with the query ranks first", () => {
    const items = ["Change status…", "Go to settings", "Set epic…", "Set parent…"].map((title) => ({ title }))

    expect(rankItems(items, "set").map((item) => item.title)).toEqual(["Set epic…", "Set parent…", "Go to settings"])
})

// GIVEN the registry commands with their keywords
// WHEN they are ranked for a word that is not in the title
// THEN the command that lists it as a keyword comes first
test("keywords find commands", () => {
    const first = (query: string) => rankItems(commands, query)[0]?.id

    expect([first("logout"), first("dark"), first("help"), first("remove"), first("trash")]).toEqual([
        "sign-out",
        "toggle-theme",
        "show-shortcuts",
        "issue-delete",
        "issue-delete",
    ])
})
