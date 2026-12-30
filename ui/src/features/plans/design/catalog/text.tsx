import { cn } from "@denrei/kit/lib/utils"
import { Heading as HeadingIcon, LinkIcon, Pilcrow, Smile } from "lucide-react"
import { choice, defineEntry, icon, longText, text } from "./catalog-types"
import { NamedIcon } from "./icons"

const toneClass = {
    primary: "text-fg-primary",
    secondary: "text-fg-secondary",
    tertiary: "text-fg-tertiary",
    brand: "text-primary",
    danger: "text-error",
}
const TONES = ["primary", "secondary", "tertiary", "brand", "danger"] as const
const toneNames = { primary: "Strong", secondary: "Normal", tertiary: "Muted", brand: "Accent", danger: "Error" }

const headingClass = {
    title: "text-title",
    section: "font-medium text-heading",
    label: "font-medium text-fg-tertiary text-meta",
}
const sizeClass = { meta: "text-meta", ui: "text-ui", body: "text-body" }
const alignClass = { start: "text-left", center: "text-center", end: "text-right" }
const iconSizeClass = { sm: "size-3.5", default: "size-4", lg: "size-6" }

export const textEntries = [
    defineEntry({
        type: "Heading",
        label: "Heading",
        group: "Text",
        icon: HeadingIcon,
        keywords: "title h1 h2",
        width: "fill",
        options: {
            text: text("Text", "Today’s route"),
            level: choice("Level", ["title", "section", "label"], "section", {
                title: "Page title",
                section: "Section",
                label: "Label",
            }),
            align: choice("Align", ["start", "center", "end"], "start"),
        },
        render: ({ values, root }) => (
            <h2
                {...root}
                className={cn(
                    "wrap-anywhere min-w-0 text-fg-primary",
                    headingClass[values.level],
                    alignClass[values.align],
                )}
            >
                {values.text}
            </h2>
        ),
    }),
    defineEntry({
        type: "Text",
        label: "Text",
        group: "Text",
        icon: Pilcrow,
        keywords: "paragraph body copy label",
        width: "fill",
        options: {
            text: longText("Text", "Saved on this phone. It is sent when you are back online."),
            size: choice("Size", ["meta", "ui", "body"], "ui", { meta: "Small", ui: "Normal", body: "Reading" }),
            tone: choice("Tone", TONES, "secondary", toneNames),
            weight: choice("Weight", ["normal", "medium"], "normal"),
            align: choice("Align", ["start", "center", "end"], "start"),
        },
        render: ({ values, root }) => (
            <p
                {...root}
                className={cn(
                    "wrap-anywhere min-w-0 whitespace-pre-line",
                    sizeClass[values.size],
                    toneClass[values.tone],
                    values.weight === "medium" && "font-medium",
                    alignClass[values.align],
                )}
            >
                {values.text}
            </p>
        ),
    }),
    defineEntry({
        type: "Link",
        label: "Link",
        group: "Text",
        icon: LinkIcon,
        keywords: "anchor url",
        width: "fit",
        options: { text: text("Text", "See all stops") },
        render: ({ values, root }) => (
            <span {...root} className="text-primary text-ui underline-offset-4 hover:underline">
                {values.text}
            </span>
        ),
    }),
    defineEntry({
        type: "Icon",
        label: "Icon",
        group: "Text",
        icon: Smile,
        keywords: "symbol glyph",
        width: "fit",
        options: {
            name: icon("Icon", "truck"),
            size: choice("Size", ["sm", "default", "lg"], "default", { sm: "Small", default: "Normal", lg: "Large" }),
            tone: choice("Tone", TONES, "secondary", toneNames),
        },
        render: ({ values, root }) => (
            <span {...root} className={cn("inline-flex shrink-0", toneClass[values.tone])}>
                <NamedIcon name={values.name || "box"} className={iconSizeClass[values.size]} />
            </span>
        ),
    }),
]
