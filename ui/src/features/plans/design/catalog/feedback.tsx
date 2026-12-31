import { EmptyState } from "@denrei/kit/components/app/chrome"
import { ProgressBar } from "@denrei/kit/components/app/progress-bar"
import { ProgressRing } from "@denrei/kit/components/app/progress-ring"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { cn } from "@denrei/kit/lib/utils"
import { BellRing, CircleDashed, Inbox, Loader, Megaphone, RectangleHorizontal } from "lucide-react"
import { choice, defineEntry, icon, number, row, text } from "./catalog-types"
import { NamedIcon } from "./icons"

const PERCENT = 100

const bannerClass = {
    info: "border-line-secondary bg-band text-fg-secondary",
    warning: "border-hue-amber-solid/40 bg-hue-amber-solid/10 text-fg-primary",
    danger: "border-error/40 bg-error/10 text-error",
    success: "border-status-completed/40 bg-status-completed/10 text-fg-primary",
}
const skeletonClass = { line: "h-3 w-full", title: "h-5 w-1/2", block: "h-24 w-full", circle: "size-8 rounded-full" }
const toastIcon = { none: "", success: "circle-check", info: "info", warning: "warning", error: "circle-alert" }
const toneNames = { normal: "Normal", warning: "Warning", danger: "Error" }

export const feedbackEntries = [
    defineEntry({
        type: "Banner",
        label: "Banner",
        group: "Feedback",
        icon: Megaphone,
        keywords: "alert notice callout message",
        width: "fill",
        options: {
            text: text("Text", "You are offline. We send everything when you are back."),
            tone: choice("Tone", ["info", "warning", "danger", "success"], "warning", { danger: "Error" }),
            icon: icon("Icon", "wifi-off"),
        },
        slots: [row("actions", "Actions")],
        render: ({ values, slots, root }) => (
            <div
                {...root}
                className={cn(
                    "flex min-w-0 shrink-0 items-center gap-2.5 rounded-lg border px-3 py-2 text-ui",
                    bannerClass[values.tone],
                )}
            >
                <NamedIcon name={values.icon} className="size-4 shrink-0" />
                <span className="wrap-anywhere min-w-0 flex-1">{values.text}</span>
                {slots.actions && <span className="flex shrink-0 items-center gap-1.5">{slots.actions}</span>}
            </div>
        ),
    }),
    defineEntry({
        type: "Toast",
        label: "Toast",
        group: "Feedback",
        icon: BellRing,
        keywords: "snackbar message notification",
        width: "fill",
        options: {
            title: text("Title", "Sent 4 actions"),
            description: text("Description", ""),
            type: choice("Kind", ["none", "success", "info", "warning", "error"], "success"),
        },
        slots: [row("action", "Action")],
        example: [{ type: "Button", slot: "action", props: { text: "Undo", variant: "outline", size: "sm" } }],
        render: ({ values, slots, root }) => (
            <div
                {...root}
                data-layer
                className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-sm items-center gap-3 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-lg"
            >
                <NamedIcon name={toastIcon[values.type]} className="size-4 shrink-0" />
                <span className="wrap-anywhere flex min-w-0 flex-1 flex-col gap-1 text-sm">
                    <span className="font-medium">{values.title}</span>
                    {values.description && <span className="text-fg-secondary">{values.description}</span>}
                </span>
                {slots.action && <span className="flex shrink-0 items-center gap-1.5">{slots.action}</span>}
            </div>
        ),
    }),
    defineEntry({
        type: "EmptyState",
        label: "Empty state",
        group: "Feedback",
        icon: Inbox,
        keywords: "nothing blank zero",
        width: "fill",
        options: {
            title: text("Title", "Nothing is waiting"),
            description: text("Description", "Everything you did today was sent."),
            icon: icon("Icon", "circle-check"),
        },
        slots: [row("action", "Action")],
        render: ({ values, slots, root }) => (
            <div {...root} className="flex min-w-0 flex-col">
                <EmptyState
                    icon={<NamedIcon name={values.icon} />}
                    title={values.title}
                    description={values.description}
                    action={slots.action && <span className="flex items-center gap-2">{slots.action}</span>}
                />
            </div>
        ),
    }),
    defineEntry({
        type: "ProgressBar",
        label: "Progress bar",
        group: "Feedback",
        icon: RectangleHorizontal,
        keywords: "loading percent meter",
        width: "fill",
        options: {
            value: number("Percent", 60, PERCENT),
            tone: choice("Tone", ["normal", "warning", "danger"], "normal", toneNames),
        },
        render: ({ values, root }) => (
            <div {...root} className="min-w-0 py-1">
                <ProgressBar
                    value={values.value}
                    max={PERCENT}
                    label="Progress"
                    valueText={`${values.value}%`}
                    tone={values.tone}
                />
            </div>
        ),
    }),
    defineEntry({
        type: "ProgressRing",
        label: "Progress ring",
        group: "Feedback",
        icon: CircleDashed,
        keywords: "loading percent circle",
        width: "fit",
        options: {
            value: number("Percent", 60, PERCENT),
            tone: choice("Tone", ["normal", "warning", "danger"], "normal", toneNames),
        },
        render: ({ values, root }) => (
            <span {...root} className="inline-flex shrink-0">
                <ProgressRing
                    value={values.value}
                    max={PERCENT}
                    label="Progress"
                    tone={values.tone}
                    className="size-4"
                />
            </span>
        ),
    }),
    defineEntry({
        type: "Skeleton",
        label: "Skeleton",
        group: "Feedback",
        icon: Loader,
        keywords: "loading placeholder",
        width: "fill",
        options: { shape: choice("Shape", ["line", "title", "block", "circle"], "line") },
        render: ({ values, root }) => (
            <Skeleton {...root} className={cn("shrink-0 animate-none", skeletonClass[values.shape])} />
        ),
    }),
]
