import { SettingsGroup } from "@denrei/kit/components/app/settings/layout"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@denrei/kit/components/ui/card"
import { Separator } from "@denrei/kit/components/ui/separator"
import { cn } from "@denrei/kit/lib/utils"
import { ImageIcon, LayoutPanelTop, Minus, Rows3, SquareStack } from "lucide-react"
import { choice, column, defineEntry, flag, marked, row, text } from "./catalog-types"

const SPACES = ["0", "1", "2", "3", "4", "6", "8"] as const
const spaceNames = { "0": "None", "1": "4 px", "2": "8 px", "3": "12 px", "4": "16 px", "6": "24 px", "8": "32 px" }

const gapClass = { "0": "gap-0", "1": "gap-1", "2": "gap-2", "3": "gap-3", "4": "gap-4", "6": "gap-6", "8": "gap-8" }
const paddingClass = { "0": "p-0", "1": "p-1", "2": "p-2", "3": "p-3", "4": "p-4", "6": "p-6", "8": "p-8" }
const alignClass = { stretch: "items-stretch", start: "items-start", center: "items-center", end: "items-end" }
const justifyClass = {
    start: "justify-start",
    center: "justify-center",
    end: "justify-end",
    between: "justify-between",
}
const surfaceClass = {
    none: "",
    band: "bg-band",
    card: "rounded-card bg-card shadow-card",
    outline: "rounded-card border border-line-secondary",
}
const ratioClass = { wide: "aspect-video", square: "aspect-square", tall: "aspect-[3/4]", banner: "aspect-[4/1]" }

export const layoutEntries = [
    defineEntry({
        type: "Stack",
        label: "Stack",
        group: "Layout",
        icon: Rows3,
        keywords: "row column box group auto layout",
        width: "fill",
        options: {
            direction: choice("Direction", ["column", "row"], "column", { column: "Down", row: "Across" }),
            gap: choice("Gap", SPACES, "2", spaceNames),
            padding: choice("Padding", SPACES, "0", spaceNames),
            align: choice("Align", ["stretch", "start", "center", "end"], "stretch"),
            justify: choice("Spread", ["start", "center", "end", "between"], "start", { between: "Space between" }),
            surface: choice("Surface", ["none", "band", "card", "outline"], "none"),
            wrap: flag("Wrap"),
        },
        slots: [marked({ name: "children", label: "Content", direction: "own" })],
        render: ({ values, slots, root }) => (
            <div
                {...root}
                className={cn(
                    "flex min-w-0",
                    values.direction === "row" ? "flex-row" : "flex-col",
                    values.wrap && "flex-wrap",
                    gapClass[values.gap],
                    paddingClass[values.padding],
                    alignClass[values.align],
                    justifyClass[values.justify],
                    surfaceClass[values.surface],
                )}
            >
                {slots.children}
            </div>
        ),
    }),
    defineEntry({
        type: "Card",
        label: "Card",
        group: "Layout",
        icon: SquareStack,
        keywords: "panel box",
        width: "fill",
        options: {
            title: text("Title", "Route 14"),
            description: text("Description", "8 stops left today"),
            size: choice("Size", ["default", "sm"], "default", { sm: "Small" }),
        },
        slots: [column("children", "Content"), row("footer", "Footer")],
        example: [
            { type: "Text", props: { text: "Next stop: 12 Mill Lane" } },
            { type: "Button", slot: "footer", props: { text: "Start", size: "sm" } },
        ],
        render: ({ values, slots, root }) => (
            <Card {...root} size={values.size} className="shrink-0">
                {(values.title || values.description) && (
                    <CardHeader>
                        {values.title && <CardTitle>{values.title}</CardTitle>}
                        {values.description && <CardDescription>{values.description}</CardDescription>}
                    </CardHeader>
                )}
                {slots.children && <CardContent className="flex flex-col gap-3">{slots.children}</CardContent>}
                {slots.footer && <CardFooter className="gap-2">{slots.footer}</CardFooter>}
            </Card>
        ),
    }),
    defineEntry({
        type: "Section",
        label: "Section",
        group: "Layout",
        icon: LayoutPanelTop,
        keywords: "group heading settings",
        width: "fill",
        options: {
            title: text("Title", "Notifications"),
            description: text("Description", "Choose what reaches you on the road."),
        },
        slots: [marked(column("children", "Content")), row("actions", "Actions")],
        example: [{ type: "SettingsRow" }],
        render: ({ values, slots, root }) => (
            <div {...root}>
                <SettingsGroup title={values.title} description={values.description} actions={slots.actions}>
                    <div className="flex flex-col gap-2">{slots.children}</div>
                </SettingsGroup>
            </div>
        ),
    }),
    defineEntry({
        type: "Divider",
        label: "Divider",
        group: "Layout",
        icon: Minus,
        keywords: "line separator rule",
        width: "fill",
        options: {
            orientation: choice("Direction", ["horizontal", "vertical"], "horizontal", {
                horizontal: "Across",
                vertical: "Down",
            }),
        },
        render: ({ values, root }) => <Separator {...root} orientation={values.orientation} />,
    }),
    defineEntry({
        type: "Image",
        label: "Image",
        group: "Layout",
        icon: ImageIcon,
        keywords: "picture photo map video placeholder",
        width: "fill",
        options: {
            label: text("What it shows", "Map of the route"),
            ratio: choice("Shape", ["wide", "square", "tall", "banner"], "wide"),
        },
        render: ({ values, root }) => (
            <div
                {...root}
                role="img"
                aria-label={values.label}
                className={cn(
                    "flex min-h-0 shrink-0 flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg bg-band px-2 text-center text-fg-tertiary text-meta",
                    ratioClass[values.ratio],
                )}
            >
                <ImageIcon aria-hidden className="size-5" />
                {values.label}
            </div>
        ),
    }),
]
