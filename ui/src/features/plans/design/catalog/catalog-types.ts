import type { LucideIcon } from "lucide-react"
import type { CSSProperties, ReactNode } from "react"
import type { PartValue } from "../design-types"

type TextOption = { kind: "text"; label: string; fallback: string; isLong?: true }
export type ChoiceOption<Value extends string = string> = {
    kind: "choice"
    label: string
    values: readonly Value[]
    fallback: Value
    /** What a person reads instead of the value. */
    names?: Partial<Record<Value, string>>
}
type FlagOption = { kind: "flag"; label: string; fallback: boolean }
type NumberOption = { kind: "number"; label: string; fallback: number; max: number }
type IconOption = { kind: "icon"; label: string; fallback: string }
type ListOption = { kind: "list"; label: string; fallback: string[]; hint?: string }

export type CatalogOption = TextOption | ChoiceOption | FlagOption | NumberOption | IconOption | ListOption
type CatalogOptions = Record<string, CatalogOption>

type ValueOf<Option extends CatalogOption> = Option extends ChoiceOption<infer Value> ? Value : Option["fallback"]
type OptionValues<Options extends CatalogOptions> = { [Name in keyof Options]: ValueOf<Options[Name]> }

export type Direction = "column" | "row"

export type CatalogSlot = {
    name: string
    label: string
    /** Which way its parts follow each other. `own` means the part has an option for it. */
    direction: Direction | "own"
    /** Nothing can be seen of the part without it, so the editor draws the empty place. */
    isMarkedWhenEmpty?: true
}

/** The outer element of a part takes these, so the editor and Play can find and size it without a wrapper. */
export type RootProps = { "data-part"?: string; "data-opens"?: string; style: CSSProperties }

export type ExamplePart = {
    type: string
    slot?: string
    props?: Record<string, PartValue>
    children?: readonly ExamplePart[]
}

export const GROUPS = ["Layout", "Text", "Actions", "Forms", "Navigation", "Data", "Overlays", "Feedback"] as const
type CatalogGroup = (typeof GROUPS)[number]

type RenderInput<Values> = { values: Values; slots: Record<string, ReactNode>; root: RootProps }

export type CatalogEntry = {
    /** Also its name in code. */
    type: string
    label: string
    group: CatalogGroup
    icon: LucideIcon
    keywords?: string
    options: CatalogOptions
    slots?: readonly CatalogSlot[]
    example?: readonly ExamplePart[]
    /** A `fit` part does not stretch in a column when nobody chose a width. */
    width: "fill" | "fit"
    // biome-ignore lint/suspicious/noExplicitAny: `defineEntry` checks the values where an entry is written
    render: (input: RenderInput<any>) => ReactNode
}

export function defineEntry<Options extends CatalogOptions>(
    entry: Omit<CatalogEntry, "options" | "render"> & {
        options: Options
        render: (input: RenderInput<OptionValues<Options>>) => ReactNode
    },
): CatalogEntry {
    return entry
}

export const text = (label: string, fallback: string): TextOption => ({ kind: "text", label, fallback })
export const longText = (label: string, fallback: string): TextOption => ({ ...text(label, fallback), isLong: true })
export const flag = (label: string, fallback = false): FlagOption => ({ kind: "flag", label, fallback })
export const icon = (label: string, fallback = ""): IconOption => ({ kind: "icon", label, fallback })
export const list = (label: string, fallback: string[], hint?: string): ListOption => ({
    kind: "list",
    label,
    fallback,
    hint,
})
export const number = (label: string, fallback: number, max: number): NumberOption => ({
    kind: "number",
    label,
    fallback,
    max,
})
export const choice = <const Value extends string>(
    label: string,
    values: readonly Value[],
    fallback: NoInfer<Value>,
    names?: Partial<Record<Value, string>>,
): ChoiceOption<Value> => ({ kind: "choice", label, values, fallback, names })

export const column = (name: string, label: string): CatalogSlot => ({ name, label, direction: "column" })
export const row = (name: string, label: string): CatalogSlot => ({ name, label, direction: "row" })
export const marked = (slot: CatalogSlot): CatalogSlot => ({ ...slot, isMarkedWhenEmpty: true })
