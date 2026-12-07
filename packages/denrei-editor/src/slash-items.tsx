import type { ChainedCommands } from "@tiptap/core"
import {
    CalendarDays,
    Code2,
    Heading1,
    Heading2,
    Heading3,
    List,
    ListChecks,
    ListOrdered,
    Minus,
    Quote,
    Type,
} from "lucide-react"
import type { ReactNode } from "react"
import type { SuggestionItem } from "./suggestions"

type SlashOption = {
    id: string
    label: string
    group: string
    icon: ReactNode
    hint?: string
    keywords: string
    apply: (chain: ChainedCommands) => ChainedCommands
}

const BASIC = "Basic blocks"
const INSERT = "Insert"

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" })

const SLASH_OPTIONS: readonly SlashOption[] = [
    {
        id: "p",
        label: "Text",
        group: BASIC,
        icon: <Type />,
        keywords: "paragraph plain",
        apply: (chain) => chain.setParagraph(),
    },
    {
        id: "h1",
        label: "Heading 1",
        group: BASIC,
        icon: <Heading1 />,
        hint: "#",
        keywords: "title big",
        apply: (chain) => chain.setHeading({ level: 1 }),
    },
    {
        id: "h2",
        label: "Heading 2",
        group: BASIC,
        icon: <Heading2 />,
        hint: "##",
        keywords: "subtitle",
        apply: (chain) => chain.setHeading({ level: 2 }),
    },
    {
        id: "h3",
        label: "Heading 3",
        group: BASIC,
        icon: <Heading3 />,
        hint: "###",
        keywords: "small",
        apply: (chain) => chain.setHeading({ level: 3 }),
    },
    {
        id: "bullet",
        label: "Bulleted list",
        group: BASIC,
        icon: <List />,
        hint: "-",
        keywords: "ul unordered",
        apply: (chain) => chain.toggleBulletList(),
    },
    {
        id: "numbered",
        label: "Numbered list",
        group: BASIC,
        icon: <ListOrdered />,
        hint: "1.",
        keywords: "ol ordered",
        apply: (chain) => chain.toggleOrderedList(),
    },
    {
        id: "todo",
        label: "Checklist",
        group: BASIC,
        icon: <ListChecks />,
        hint: "[]",
        keywords: "todo task checkbox",
        apply: (chain) => chain.toggleTaskList(),
    },
    {
        id: "quote",
        label: "Quote",
        group: BASIC,
        icon: <Quote />,
        hint: ">",
        keywords: "blockquote",
        apply: (chain) => chain.toggleBlockquote(),
    },
    {
        id: "code",
        label: "Code block",
        group: BASIC,
        icon: <Code2 />,
        hint: "```",
        keywords: "snippet pre",
        apply: (chain) => chain.toggleCodeBlock(),
    },
    {
        id: "divider",
        label: "Divider",
        group: BASIC,
        icon: <Minus />,
        hint: "---",
        keywords: "separator hr line",
        apply: (chain) => chain.setHorizontalRule(),
    },
    {
        id: "date",
        label: "Today’s date",
        group: INSERT,
        icon: <CalendarDays />,
        keywords: "date today now",
        apply: (chain) => chain.insertContent(dateFormat.format(new Date())),
    },
]

export const TURN_INTO_OPTIONS = SLASH_OPTIONS.filter((option) => option.group === BASIC && option.id !== "divider")

export function slashItems(query: string): SuggestionItem[] {
    const q = query.trim().toLowerCase()
    return SLASH_OPTIONS.filter((option) =>
        `${option.label} ${option.id} ${option.keywords}`.toLowerCase().includes(q),
    ).map(({ apply, ...option }) => ({
        ...option,
        run: (editor, range) => apply(editor.chain().focus().deleteRange(range)).run(),
    }))
}
