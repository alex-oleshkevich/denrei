import { MarkdownManager } from "@tiptap/markdown"
import { StarterKit } from "@tiptap/starter-kit"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, test } from "vitest"
import { RichTextView } from "./RichTextView"
import { referenceNode } from "./reference-node"
import { isTooNested } from "./syntax"
import { HOSTILE_BODIES } from "./test/sample-data"

const HOSTILE_LENGTH = 10_000
const PARSE_BUDGET_MS = 500
const REALISTIC_LENGTH = 100_000

const section = (index: number) => `## Section ${index}

The checkout service retries a failed charge **twice** and logs each attempt with \`retry_count\` and \`payment_id\`. Ask [[user:u1]] before changing [[issue:i${index}]]; see the [runbook](https://example.com/runbooks/payments_${index}) and *the incident notes*.

- [x] Add logging around the \`charge_card\` call
- [ ] Write a regression test for **saved cards**
- Owner: [[user:u2]], reviewer: [[user:u3]]
  - Sub-point with _emphasis_ and a [link](https://example.com/a_b_c)

> Do not ship a fix before the bank confirms the flow. The **retry** must stay *idempotent*.

\`\`\`python
def retry_charge(payment_id, max_attempts=2):
    for attempt_number in range(max_attempts):
        result = charge_card(payment_id=payment_id, attempt_number=attempt_number)
        if result.is_success:
            return result
    raise PaymentError(f"payment {payment_id} failed after {max_attempts} attempts")
\`\`\`

| Field | Meaning |
| --- | --- |
| \`retry_count\` | attempts so far |
| \`payment_id\` | the **charge** id |
`

const REALISTIC_BODY = Array.from({ length: Math.ceil(REALISTIC_LENGTH / section(0).length) + 1 }, (_, index) =>
    section(index),
).join("\n")

const markdown = new MarkdownManager({ extensions: [StarterKit, referenceNode({ current: [] })] })

test.each([
    ["brackets", "[".repeat(HOSTILE_LENGTH)],
    ["unclosed tokens", "[[a:".repeat(HOSTILE_LENGTH / 4)],
])("a body of %s parses within budget", (_, body) => {
    const started = performance.now()
    markdown.parse(body)
    expect(performance.now() - started).toBeLessThan(PARSE_BUDGET_MS)
})

test("a token parses into a reference and serializes back", () => {
    const body = "Ask [[person:p1]] now"
    const doc = markdown.parse(body)
    expect(doc.content?.[0]?.content?.[1]).toMatchObject({ type: "reference", attrs: { kind: "person", id: "p1" } })
    expect(markdown.serialize(doc)).toBe(body)
})

test("the view renders hostile markdown without unsafe links, images or raw HTML", () => {
    const body = [
        "[safe](https://example.com)",
        "[click](javascript:alert(1)) [mixed](JaVaScRiPt:alert(1)) <javascript:alert(1)>",
        "[data](data:text/html;base64,PHNjcmlwdD4=) ![pixel](https://tracker.example/p.png)",
        "text <img src=x onerror=alert(1)> more",
        "<script>alert(1)</script>",
        "<div onclick=alert(1)>block</div>",
    ].join("\n\n")

    const html = renderToStaticMarkup(createElement(RichTextView, { markdown: body }))

    expect(html.match(/<a /g)).toHaveLength(1)
    expect(html).toContain('href="https://example.com" target="_blank" rel="noopener noreferrer nofollow"')
    expect(html).not.toMatch(/<(img|script)\b/)
    expect(html).not.toMatch(/<[^>]* on(error|click)=/)
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
})

test.each(Object.entries(HOSTILE_BODIES))("the view shows deeply nested %s as plain text within budget", (_, body) => {
    const started = performance.now()
    const html = renderToStaticMarkup(createElement(RichTextView, { markdown: body }))
    expect(performance.now() - started).toBeLessThan(PARSE_BUDGET_MS)
    expect(html).toContain(`<p>${body.replaceAll(">", "&gt;")}</p>`)
})

test.each(Object.entries(HOSTILE_BODIES))("deeply nested %s is too nested to parse", (_, body) => {
    expect(isTooNested(body)).toBe(true)
})

test("a long realistic description is not too nested to parse", () => {
    expect(REALISTIC_BODY.length).toBeGreaterThan(REALISTIC_LENGTH)
    expect(isTooNested(REALISTIC_BODY)).toBe(false)
})

test.each(["[ [[issue:x]] ](https://example.com)", "[see [[issue:x]] now](https://example.com)"])(
    "a reference token in a link label never nests the host's link: %s",
    (body) => {
        const linkedChip = () => createElement("a", { href: "https://example.com/issues/x" }, "x")
        const html = renderToStaticMarkup(createElement(RichTextView, { markdown: body, renderReference: linkedChip }))

        expect(html.match(/<a /g)).toHaveLength(2)
        expect(html).not.toMatch(/<a [^>]*>(?:(?!<\/a>).)*<a /)
    },
)

test("the view renders a loose task list with checkboxes and no brackets", () => {
    const html = renderToStaticMarkup(createElement(RichTextView, { markdown: "- [ ] first\n\n- [x] second" }))

    expect(html.match(/type="checkbox"/g)).toHaveLength(2)
    expect(html).not.toContain("[")
})
