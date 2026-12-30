import { DialogFooter, DialogHeader } from "@denrei/kit/components/ui/dialog"
import { cn } from "@denrei/kit/lib/utils"
import { AppWindow, MessageCircle, MessageSquareText, PanelRight, SquareMenu, TextSelect } from "lucide-react"
import type { ReactNode } from "react"
import { choice, column, defineEntry, flag, icon, marked, row, text } from "./catalog-types"
import { NamedIcon } from "./icons"

// The kit draws these only while they are open, in a portal, and takes the focus. A screen shows them as a still
// picture, so they are drawn here from the same tokens, inside the screen, which contains `fixed`.
const popupClass = "rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10"
const titleClass = "font-heading font-medium text-base leading-none"
const sheetClass = {
    bottom: "inset-x-0 bottom-0 border-t",
    right: "inset-y-0 right-0 w-3/4 max-w-sm border-l",
    left: "inset-y-0 left-0 w-3/4 max-w-sm border-r",
}

type BackdropProps = { children: ReactNode }

function Backdrop({ children }: BackdropProps) {
    return (
        <div data-layer className="fixed inset-0 z-40 bg-black/10">
            {children}
        </div>
    )
}

type AnchoredProps = { anchor: ReactNode; children: ReactNode }

function Anchored({ anchor, children }: AnchoredProps) {
    return (
        <>
            {anchor}
            <div data-layer className="absolute top-full left-0 z-30 mt-1">
                {children}
            </div>
        </>
    )
}

export const overlayEntries = [
    defineEntry({
        type: "Dialog",
        label: "Dialog",
        group: "Overlays",
        icon: AppWindow,
        keywords: "modal popup confirm",
        width: "fill",
        options: {
            title: text("Title", "Delete this action?"),
            description: text("Description", "The photo is only on this phone. It cannot be restored."),
        },
        slots: [column("children", "Content"), row("footer", "Footer")],
        example: [
            { type: "Button", slot: "footer", props: { text: "Cancel", variant: "outline" } },
            { type: "Button", slot: "footer", props: { text: "Delete", variant: "destructive" } },
        ],
        render: ({ values, slots, root }) => (
            <Backdrop>
                <div
                    {...root}
                    className="absolute top-1/2 left-1/2 grid w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-popover p-4 text-popover-foreground text-sm ring-1 ring-foreground/10"
                >
                    <DialogHeader>
                        <h2 className={titleClass}>{values.title}</h2>
                        {values.description && <p className="text-muted-foreground text-sm">{values.description}</p>}
                    </DialogHeader>
                    {slots.children && <div className="flex min-w-0 flex-col gap-3">{slots.children}</div>}
                    {slots.footer && <DialogFooter className="flex-row justify-end">{slots.footer}</DialogFooter>}
                </div>
            </Backdrop>
        ),
    }),
    defineEntry({
        type: "Sheet",
        label: "Sheet",
        group: "Overlays",
        icon: PanelRight,
        keywords: "drawer panel side bottom",
        width: "fill",
        options: {
            title: text("Title", "Parcel 4821"),
            side: choice("Side", ["bottom", "right", "left"], "bottom"),
        },
        slots: [column("children", "Content"), row("footer", "Footer")],
        example: [
            { type: "Property", props: { label: "Address", value: "12 Mill Lane", icon: "map-pin" } },
            { type: "Property" },
            { type: "Button", slot: "footer", props: { text: "Send now" } },
        ],
        render: ({ values, slots, root }) => (
            <Backdrop>
                <div
                    {...root}
                    className={cn(
                        "absolute flex flex-col gap-4 bg-popover p-4 text-popover-foreground text-sm shadow-lg",
                        sheetClass[values.side],
                    )}
                >
                    {values.title && <h2 className={titleClass}>{values.title}</h2>}
                    {slots.children && <div className="flex min-w-0 flex-col gap-2">{slots.children}</div>}
                    {slots.footer && <div className="mt-auto flex items-center gap-2">{slots.footer}</div>}
                </div>
            </Backdrop>
        ),
    }),
    defineEntry({
        type: "Menu",
        label: "Menu",
        group: "Overlays",
        icon: SquareMenu,
        keywords: "dropdown context actions",
        width: "fit",
        options: {},
        slots: [row("trigger", "Button"), marked(column("children", "Items"))],
        example: [
            { type: "IconButton", slot: "trigger" },
            { type: "MenuItem", props: { text: "Send now", icon: "send" } },
            { type: "MenuItem", props: { text: "Delete", icon: "trash", danger: true } },
        ],
        render: ({ slots, root }) => (
            <div {...root} className="relative flex shrink-0">
                <Anchored anchor={slots.trigger}>
                    <div className={cn(popupClass, "flex min-w-50 flex-col p-1")}>{slots.children}</div>
                </Anchored>
            </div>
        ),
    }),
    defineEntry({
        type: "MenuItem",
        label: "Menu item",
        group: "Overlays",
        icon: TextSelect,
        keywords: "action option",
        width: "fill",
        options: {
            text: text("Text", "Send now"),
            icon: icon("Icon"),
            shortcut: text("Key", ""),
            focused: flag("Pointed at"),
            danger: flag("Danger"),
        },
        render: ({ values, root }) => (
            <span
                {...root}
                className={cn(
                    "flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-sm [&_svg]:size-4 [&_svg]:shrink-0",
                    values.focused && "bg-accent text-accent-foreground",
                    values.danger && "text-destructive",
                )}
            >
                <NamedIcon name={values.icon} />
                <span className="min-w-0 truncate">{values.text}</span>
                {values.shortcut && (
                    <span className="ml-auto text-muted-foreground text-xs tracking-widest">{values.shortcut}</span>
                )}
            </span>
        ),
    }),
    defineEntry({
        type: "Popover",
        label: "Popover",
        group: "Overlays",
        icon: MessageSquareText,
        keywords: "popup bubble panel",
        width: "fit",
        options: {},
        slots: [row("trigger", "Button"), marked(column("children", "Content"))],
        example: [
            { type: "Button", slot: "trigger", props: { text: "Why?", variant: "outline", size: "sm" } },
            { type: "Text", props: { text: "This phone has been offline for 6 minutes." } },
        ],
        render: ({ slots, root }) => (
            <div {...root} className="relative flex shrink-0">
                <Anchored anchor={slots.trigger}>
                    <div className={cn(popupClass, "flex w-72 flex-col gap-2.5 p-2.5 text-sm")}>{slots.children}</div>
                </Anchored>
            </div>
        ),
    }),
    defineEntry({
        type: "Tooltip",
        label: "Tooltip",
        group: "Overlays",
        icon: MessageCircle,
        keywords: "hint help hover",
        width: "fit",
        options: { text: text("Text", "Waiting for a connection") },
        slots: [row("trigger", "Pointed at")],
        example: [{ type: "IconButton", slot: "trigger", props: { icon: "cloud-off", label: "Offline" } }],
        render: ({ values, slots, root }) => (
            <div {...root} className="relative flex shrink-0">
                <Anchored anchor={slots.trigger}>
                    <span className="block w-max max-w-xs rounded-md bg-foreground px-3 py-1.5 text-background text-xs">
                        {values.text}
                    </span>
                </Anchored>
            </div>
        ),
    }),
]
