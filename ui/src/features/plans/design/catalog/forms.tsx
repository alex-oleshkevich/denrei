import { SearchField } from "@denrei/kit/components/app/search-field"
import { Checkbox, Field } from "@denrei/kit/components/app/settings/controls"
import { selectTriggerClass } from "@denrei/kit/components/app/settings/select"
import { Input } from "@denrei/kit/components/ui/input"
import { Switch } from "@denrei/kit/components/ui/switch"
import { Textarea } from "@denrei/kit/components/ui/textarea"
import { cn } from "@denrei/kit/lib/utils"
import {
    ChevronDown,
    CircleDot,
    FormInput,
    RectangleEllipsis,
    Search,
    SquareCheck,
    TextCursorInput,
    ToggleRight,
    WrapText,
} from "lucide-react"
import { choice, column, defineEntry, flag, marked, text } from "./catalog-types"

const ignoreChange = () => undefined

export const formEntries = [
    defineEntry({
        type: "FormField",
        label: "Form field",
        group: "Forms",
        icon: FormInput,
        keywords: "label hint input",
        width: "fill",
        options: { label: text("Label", "Recipient"), hint: text("Hint", "") },
        slots: [marked(column("children", "Control"))],
        example: [{ type: "Input", props: { placeholder: "Name on the parcel" } }],
        render: ({ values, slots, root }) => (
            <div {...root}>
                <Field label={values.label} hint={values.hint} group>
                    {slots.children}
                </Field>
            </div>
        ),
    }),
    defineEntry({
        type: "Input",
        label: "Input",
        group: "Forms",
        icon: TextCursorInput,
        keywords: "text field",
        width: "fill",
        options: {
            value: text("Value", ""),
            placeholder: text("Placeholder", "Search or type a name"),
            invalid: flag("Error"),
            disabled: flag("Disabled"),
        },
        render: ({ values, root }) => (
            <Input
                {...root}
                readOnly
                aria-label={values.placeholder}
                value={values.value}
                placeholder={values.placeholder}
                aria-invalid={values.invalid}
                disabled={values.disabled}
            />
        ),
    }),
    defineEntry({
        type: "Textarea",
        label: "Text area",
        group: "Forms",
        icon: WrapText,
        keywords: "multiline note comment",
        width: "fill",
        options: {
            value: text("Value", ""),
            placeholder: text("Placeholder", "Add a note for the dispatcher"),
            invalid: flag("Error"),
            disabled: flag("Disabled"),
        },
        render: ({ values, root }) => (
            <Textarea
                {...root}
                readOnly
                className="resize-none"
                aria-label={values.placeholder}
                value={values.value}
                placeholder={values.placeholder}
                aria-invalid={values.invalid}
                disabled={values.disabled}
            />
        ),
    }),
    defineEntry({
        type: "SearchField",
        label: "Search field",
        group: "Forms",
        icon: Search,
        keywords: "find filter",
        width: "fill",
        options: { value: text("Value", ""), placeholder: text("Placeholder", "Search stops") },
        render: ({ values, root }) => (
            <div {...root}>
                <SearchField
                    readOnly
                    label={values.placeholder}
                    value={values.value}
                    placeholder={values.placeholder}
                    onValueChange={ignoreChange}
                />
            </div>
        ),
    }),
    defineEntry({
        type: "Select",
        label: "Select",
        group: "Forms",
        icon: RectangleEllipsis,
        keywords: "dropdown picker combobox",
        width: "fit",
        options: { value: text("Value", "By distance"), disabled: flag("Disabled") },
        render: ({ values, root }) => (
            <button
                {...root}
                type="button"
                disabled={values.disabled}
                className={cn(selectTriggerClass, "disabled:opacity-50")}
            >
                <span className="truncate">{values.value}</span>
                <ChevronDown aria-hidden className="ml-auto size-3 shrink-0 text-fg-tertiary" />
            </button>
        ),
    }),
    defineEntry({
        type: "Checkbox",
        label: "Checkbox",
        group: "Forms",
        icon: SquareCheck,
        keywords: "tick option",
        width: "fit",
        options: {
            label: text("Text", "Leave with a neighbor"),
            checked: flag("Ticked", true),
            disabled: flag("Disabled"),
        },
        render: ({ values, root }) => (
            <div {...root} className="flex min-w-0 items-center gap-2 text-fg-secondary text-ui">
                <Checkbox
                    label={values.label}
                    checked={values.checked}
                    disabled={values.disabled}
                    onChange={ignoreChange}
                />
                <span className="min-w-0 truncate">{values.label}</span>
            </div>
        ),
    }),
    defineEntry({
        type: "Radio",
        label: "Radio button",
        group: "Forms",
        icon: CircleDot,
        keywords: "option choice",
        width: "fit",
        options: { label: text("Text", "Deliver today"), checked: flag("Chosen", true) },
        render: ({ values, root }) => (
            <div {...root} className="flex min-w-0 items-center gap-2 text-fg-secondary text-ui">
                <span
                    className={cn(
                        "grid size-3.5 shrink-0 place-items-center rounded-full border",
                        values.checked ? "border-transparent bg-brand" : "border-line-secondary bg-panel",
                    )}
                >
                    {values.checked && <span className="size-1.5 rounded-full bg-brand-foreground" />}
                </span>
                <span className="min-w-0 truncate">{values.label}</span>
            </div>
        ),
    }),
    defineEntry({
        type: "Switch",
        label: "Switch",
        group: "Forms",
        icon: ToggleRight,
        keywords: "toggle on off",
        width: "fit",
        options: {
            label: text("Accessible name", "Notify the customer"),
            checked: flag("On", true),
            size: choice("Size", ["sm", "default"], "default", { sm: "Small", default: "Normal" }),
            disabled: flag("Disabled"),
        },
        render: ({ values, root }) => (
            <span {...root} className="flex shrink-0">
                <Switch
                    aria-label={values.label}
                    checked={values.checked}
                    size={values.size}
                    disabled={values.disabled}
                />
            </span>
        ),
    }),
]
