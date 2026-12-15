import { expect, test, vi } from "vitest"
import { api } from "@/lib/api"
import { sendIssueChange } from "./issues-data"

vi.mock("@/lib/api", () => ({ api: vi.fn(async () => ({})) }))

test("GIVEN a change with fields and labels THEN both PATCH and PUT labels are sent in order", async () => {
    await sendIssueChange("acme", "p1", async () => null, "i1", { title: "New", label_ids: ["l1"] })
    expect(vi.mocked(api).mock.calls.map(([method, path, body]) => [method, path.split("/issues/")[1], body])).toEqual([
        ["PATCH", "i1", { title: "New" }],
        ["PUT", "i1/labels", { label_ids: ["l1"] }],
    ])
})
