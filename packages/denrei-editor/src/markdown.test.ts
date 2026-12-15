import { MarkdownManager } from "@tiptap/markdown"
import { StarterKit } from "@tiptap/starter-kit"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, test } from "vitest"
import { embed } from "./embed-node"
import { mediaExtensions } from "./media-node"
import { RichTextView } from "./RichTextView"
import { referenceNode } from "./reference-node"
import { callout, table, toggle } from "./rich-block-nodes"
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

const markdown = new MarkdownManager({
    extensions: [
        StarterKit,
        referenceNode({ current: [] }),
        ...mediaExtensions({ current: {} }),
        embed,
        callout,
        ...toggle,
        ...table,
    ],
})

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

test("a typed [[Title]] serializes with escaped brackets and the view shows it as text", () => {
    const typed = {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "see [[zzA-1]] here" }] }],
    }
    const body = markdown.serialize(typed)

    expect(body).toBe(String.raw`see \[\[zzA-1\]\] here`)
    expect(markdown.serialize(markdown.parse(body))).toBe(body)
    expect(renderToStaticMarkup(createElement(RichTextView, { markdown: body }))).toContain("<p>see [[zzA-1]] here</p>")
})

test("a code fence keeps its language through a round trip", () => {
    const body = "```rust\nfn main() {}\n```"
    expect(markdown.serialize(markdown.parse(body))).toBe(body)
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

const FILE_ID = "0b5f3c1e-7a2d-4c88-9d41-2f6e8a1b3c4d"

test("a file image parses into a media block and serializes back", () => {
    const body = `Before\n\n![a.png](file:${FILE_ID})\n\nAfter`
    const doc = markdown.parse(body)

    expect(doc.content?.[1]).toMatchObject({ type: "media", attrs: { file_id: FILE_ID, name: "a.png" } })
    expect(markdown.serialize(doc)).toBe(body)
})

test("an image with another source is not a media block", () => {
    const doc = markdown.parse("![pixel](https://tracker.example/p.png)")

    expect(JSON.stringify(doc)).not.toContain('"media"')
})

test("the view renders a file image as a media block", () => {
    const html = renderToStaticMarkup(createElement(RichTextView, { markdown: `![a.png](file:${FILE_ID})` }))

    expect(html).toContain('data-slot="media-block"')
    expect(html).not.toMatch(/<img\b/)
})

const roundTrip = (body: string) => markdown.serialize(markdown.parse(body))

test.each(["note", "tip", "warning", "caution"])(
    "a %s callout keeps its kind and body through a round trip",
    (kind) => {
        const body = `Before\n\n> [!${kind.toUpperCase()}]\n> Mind the **gap**.\n>\n> - one\n> - two\n\nAfter`

        expect(markdown.parse(body).content?.[1]).toMatchObject({ type: "callout", attrs: { kind } })
        expect(roundTrip(body)).toBe(body)
    },
)

test("a plain quote and an unknown alert stay quotes", () => {
    expect(JSON.stringify(markdown.parse("> [!DANGER]\n> text"))).not.toContain('"callout"')
    expect(roundTrip("> just a quote")).toBe("> just a quote")
})

test("a toggle keeps its summary and body through a round trip", () => {
    const body = "<details>\n<summary>Why &lt;retry &amp; more</summary>\n\nFirst\n\n- a\n- b\n\n</details>"

    expect(markdown.parse(body).content?.[0]).toMatchObject({ type: "details" })
    expect(roundTrip(body)).toBe(body)
})

test("a toggle nested in a toggle keeps both through a round trip", () => {
    const body =
        "<details>\n<summary>Outer</summary>\n\n<details>\n<summary>Inner</summary>\n\ninside\n\n</details>\n\nafter\n\n</details>"

    expect(roundTrip(body)).toBe(body)
})

test("the view renders callouts and toggles and still blocks other raw HTML", () => {
    const body = [
        "> [!WARNING]\n> Careful",
        "<details>\n<summary>More</summary>\n\nhidden **body**\n\n</details>",
        "<details onclick=alert(1)>\n<summary>x</summary>\n\n</details>",
        "<details>\n<summary><b>x</b></summary>\n\nbody\n\n</details>",
    ].join("\n\n")
    const html = renderToStaticMarkup(createElement(RichTextView, { markdown: body }))

    expect(html).toContain('data-slot="callout" data-kind="warning"')
    expect(html).toMatch(/<summary><svg[^>]*>.*<\/svg>More<\/summary>/)
    expect(html.match(/<details/g)).toHaveLength(1)
    expect(html).toContain("&lt;details onclick=alert(1)&gt;")
    expect(html).not.toMatch(/<b>/)
})

test("the view gives every code block a Copy button", () => {
    const html = renderToStaticMarkup(createElement(RichTextView, { markdown: "```rust\nfn main() {}\n```" }))

    expect(html).toContain('aria-label="Copy code"')
})

const TABLE = "| Name    | Count |\n| ------- | ----- |\n| retries | 2     |\n| ids     | 14    |"

test("a table keeps its header and cells through a round trip", () => {
    expect(markdown.parse(`Before\n\n${TABLE}`).content?.[1]).toMatchObject({ type: "table" })
    expect(roundTrip(`Before\n\n${TABLE}\n\nAfter`)).toBe(`Before\n\n${TABLE}\n\nAfter`)
})

test("the view renders a table in a scrolling wrapper with a header row", () => {
    const html = renderToStaticMarkup(createElement(RichTextView, { markdown: TABLE }))

    expect(html).toMatch(/<section class="tableWrapper"[^>]*><table><thead>/)
    expect(html.match(/<th[ >]/g)).toHaveLength(2)
    expect(html.match(/<td/g)).toHaveLength(4)
})

const VIDEO_URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"

test("a provider URL alone on a line is an embed and serializes back to the same line", () => {
    const body = `Before\n\n${VIDEO_URL}\n\nAfter`
    const doc = markdown.parse(body)

    expect(doc.content?.[1]).toMatchObject({ type: "embed", attrs: { url: VIDEO_URL } })
    expect(markdown.serialize(doc)).toBe(body)
})

test.each([
    ["an unlisted host", "https://example.com/watch?v=dQw4w9WgXcQ"],
    ["a look-alike host", "https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ"],
    ["a URL inside a sentence", `watch ${VIDEO_URL} now`],
    ["a markdown link", `[video](${VIDEO_URL})`],
])("%s stays a paragraph", (_name, body) => {
    expect(JSON.stringify(markdown.parse(body))).not.toContain('"embed"')
})

test("the view renders a provider URL as a sandboxed iframe built from the parsed id", () => {
    const html = renderToStaticMarkup(createElement(RichTextView, { markdown: VIDEO_URL }))

    expect(html).toContain('src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"')
    expect(html).toContain('sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"')
    expect(html).toContain('referrerPolicy="strict-origin-when-cross-origin"')
    expect(html).toContain(`href="${VIDEO_URL}"`)
})

test.each([5_000, 20_000])("a paragraph of %i brackets is too nested and the view shows it within budget", (count) => {
    const body = "[".repeat(count)
    const started = performance.now()
    const html = renderToStaticMarkup(createElement(RichTextView, { markdown: body }))

    expect(isTooNested(body)).toBe(true)
    expect(performance.now() - started).toBeLessThan(PARSE_BUDGET_MS)
    expect(html).toContain(`<p>${body}</p>`)
})

test("a reference the host cannot resolve renders a fallback label", () => {
    const html = renderToStaticMarkup(
        createElement(RichTextView, { markdown: "see [[page:abc]] here", renderReference: () => undefined }),
    )

    expect(html).toContain("abc")
})

const typedDoc = (text: string) => ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

test("typed angle brackets survive save and render as text, never as HTML", () => {
    const typed = "<script>alert(1)</script> <img src=x onerror=alert(1)>"
    const html = renderToStaticMarkup(createElement(RichTextView, { markdown: markdown.serialize(typedDoc(typed)) }))

    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt; &lt;img src=x onerror=alert(1)&gt;")
    expect(html).not.toContain("&amp;")
    expect(html).not.toMatch(/<(img|script)\b/)
})

test("a markdown link saves and renders as a link, and javascript: stays inert", () => {
    const linked = (href: string) => ({
        type: "doc",
        content: [
            {
                type: "paragraph",
                content: [{ type: "text", text: "link", marks: [{ type: "link", attrs: { href } }] }],
            },
        ],
    })
    const render = (href: string) =>
        renderToStaticMarkup(createElement(RichTextView, { markdown: markdown.serialize(linked(href)) }))

    expect(render("https://example.com")).toContain('<a href="https://example.com"')
    expect(render("javascript:alert(1)")).not.toContain("<a ")
})
