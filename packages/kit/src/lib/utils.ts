import { createCn } from "cn/config"

export const FONT_SIZE_TOKENS = [
    "meta",
    "ui",
    "row",
    "body",
    "heading",
    "subtitle",
    "title",
    "doc-h1",
    "poster",
    "poster-lg",
    "doc-h2",
    "doc-h3",
    "doc-title",
    "code",
    "glyph-xs",
] as const

/** `text-ui` would read as a text colour and drop the `text-fg-*` before it, unless the merge engine knows the custom scale. */
export const cn = createCn({
    extend: {
        theme: {
            spacing: [
                "control",
                "pill",
                "item",
                "nav",
                "sidebar",
                "prop",
                "band",
                "row",
                "toolbar",
                "header",
                "card",
                "card-gap",
                "touch",
            ],
        },
        classGroups: {
            "font-size": [{ text: [...FONT_SIZE_TOKENS] }],
        },
    },
})
