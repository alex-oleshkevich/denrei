import { Chip } from "@denrei/kit/components/app/pills"
import { Button } from "@denrei/kit/components/ui/button"
import { MousePointerClick, SquareMousePointer, Tags } from "lucide-react"
import { choice, defineEntry, flag, icon, text } from "./catalog-types"
import { NamedIcon } from "./icons"

const VARIANTS = ["default", "outline", "secondary", "ghost", "destructive", "link"] as const
const variantNames = { default: "Primary", destructive: "Danger" }

export const actionEntries = [
    defineEntry({
        type: "Button",
        label: "Button",
        group: "Actions",
        icon: MousePointerClick,
        keywords: "action submit cta",
        width: "fit",
        options: {
            text: text("Text", "Send now"),
            variant: choice("Look", VARIANTS, "default", variantNames),
            size: choice("Size", ["xs", "sm", "default", "lg"], "default", {
                xs: "Tiny",
                sm: "Small",
                default: "Normal",
                lg: "Large",
            }),
            icon: icon("Icon"),
            disabled: flag("Disabled"),
        },
        render: ({ values, root }) => (
            <Button {...root} variant={values.variant} size={values.size} disabled={values.disabled}>
                <NamedIcon name={values.icon} />
                <span className="truncate">{values.text}</span>
            </Button>
        ),
    }),
    defineEntry({
        type: "IconButton",
        label: "Icon button",
        group: "Actions",
        icon: SquareMousePointer,
        keywords: "action toolbar",
        width: "fit",
        options: {
            icon: icon("Icon", "more"),
            label: text("Accessible name", "More actions"),
            variant: choice("Look", VARIANTS, "ghost", variantNames),
            size: choice("Size", ["icon-xs", "icon-sm", "icon", "icon-lg"], "icon", {
                "icon-xs": "Tiny",
                "icon-sm": "Small",
                icon: "Normal",
                "icon-lg": "Large",
            }),
            disabled: flag("Disabled"),
        },
        render: ({ values, root }) => (
            <Button
                {...root}
                variant={values.variant}
                size={values.size}
                aria-label={values.label}
                disabled={values.disabled}
            >
                <NamedIcon name={values.icon || "box"} />
            </Button>
        ),
    }),
    defineEntry({
        type: "Chip",
        label: "Chip",
        group: "Actions",
        icon: Tags,
        keywords: "property picker filter",
        width: "fit",
        options: { label: text("Text", "Today"), icon: icon("Icon", "calendar") },
        render: ({ values, root }) => (
            <Chip {...root} label={values.label} icon={values.icon ? <NamedIcon name={values.icon} /> : undefined} />
        ),
    }),
]
