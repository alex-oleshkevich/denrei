import { expect, test } from "vitest"
import { parseFrame } from "./frames"

test("parses the three server frames and drops bad changes", () => {
    expect(parseFrame('{"v":1,"type":"hello","sync_id":4}')).toEqual({ type: "hello", syncId: 4 })
    expect(parseFrame('{"v":1,"type":"resync","reason":"lagged"}')).toEqual({ type: "resync" })
    expect(
        parseFrame(
            '{"v":1,"type":"delta","sync_id":5,"changes":[{"model":"m","id":"1","action":"D","data":null},{"id":"2"},7]}',
        ),
    ).toEqual({ type: "delta", syncId: 5, changes: [{ model: "m", id: "1", action: "D", data: null }] })
    expect(parseFrame(new ArrayBuffer(1))).toBeNull()
})
