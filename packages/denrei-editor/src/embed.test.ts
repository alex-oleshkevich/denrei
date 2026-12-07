import { expect, test } from "vitest"
import { parseEmbed } from "./embed"

const YOUTUBE_ID = "dQw4w9WgXcQ"
const LOOM_ID = "0123456789abcdef0123456789abcdef"
const FIGMA_KEY = "AbCdEfGhIjKlMn"

test.each([
    [`https://www.youtube.com/watch?v=${YOUTUBE_ID}&t=10`, `https://www.youtube-nocookie.com/embed/${YOUTUBE_ID}`],
    [`https://youtu.be/${YOUTUBE_ID}?si=x`, `https://www.youtube-nocookie.com/embed/${YOUTUBE_ID}`],
    [`https://www.youtube.com/shorts/${YOUTUBE_ID}`, `https://www.youtube-nocookie.com/embed/${YOUTUBE_ID}`],
    ["https://vimeo.com/76979871", "https://player.vimeo.com/video/76979871"],
    [`https://www.loom.com/share/${LOOM_ID}`, `https://www.loom.com/embed/${LOOM_ID}`],
    [
        `https://www.figma.com/design/${FIGMA_KEY}/Name?node-id=1-2`,
        `https://www.figma.com/embed?embed_host=denrei&url=${encodeURIComponent(`https://www.figma.com/design/${FIGMA_KEY}`)}`,
    ],
])("%s embeds from its parsed id", (url, src) => {
    expect(parseEmbed(url)?.src).toBe(src)
})

test.each([
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    `http://www.youtube.com/watch?v=${YOUTUBE_ID}`,
    `https://youtube.com.evil.test/watch?v=${YOUTUBE_ID}`,
    `https://evilyoutube.com/watch?v=${YOUTUBE_ID}`,
    `https://youtube.com@evil.test/watch?v=${YOUTUBE_ID}`,
    `https://user:pw@www.youtube.com/watch?v=${YOUTUBE_ID}`,
    `https://www.youtube.com:8443/watch?v=${YOUTUBE_ID}`,
    `https://youtu.be.evil.test/${YOUTUBE_ID}`,
    'https://www.youtube.com/watch?v=abc"onload="x',
    "https://www.youtube.com/watch?v=../../evil1",
    "https://www.youtube.com/watch?v=dQw4w9WgXcQextra",
    "https://youtu.be/dQw4w9W/XcQ",
    "https://youtu.be/dQw4w9WgXc'",
    "https://vimeo.com/12",
    "https://vimeo.com/123456789/../x",
    "https://vimeo.com/evil",
    "https://www.loom.com/share/ZZZZ456789abcdef0123456789abcdef",
    "https://www.loom.com/share/0123456789abcdef0123456789abcdef/../x",
    "https://www.figma.com/design/ab",
    'https://www.figma.com/design/AbCdEfGhIj"onload=1/x',
    "https://www.figma.com.evil.test/design/AbCdEfGhIjKlMn",
    "https://example.com/watch?v=dQw4w9WgXcQ",
    "not a url",
    "",
])("%s is not embedded", (url) => {
    expect(parseEmbed(url)).toBeUndefined()
})
