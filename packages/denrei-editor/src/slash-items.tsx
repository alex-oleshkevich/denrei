import type { ChainedCommands } from "@tiptap/core"
import {
    CalendarDays,
    ChevronRight,
    Code2,
    Globe,
    Heading1,
    Heading2,
    Heading3,
    Image,
    Info,
    List,
    ListChecks,
    ListOrdered,
    Minus,
    Music,
    Paperclip,
    Quote,
    Table,
    Type,
    Video,
} from "lucide-react"
import type { ReactNode } from "react"
import { uploadFiles } from "./media-node"
import type { SuggestionItem } from "./suggestions"
import type { UploadFile } from "./types"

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
const RICH = "Rich blocks"
const INSERT = "Insert"
const MEDIA = "Media"

const MEDIA_OPTIONS = [
    { id: "image", label: "Image", icon: <Image />, keywords: "picture photo", accept: "image/*" },
    { id: "video", label: "Video", icon: <Video />, keywords: "movie clip", accept: "video/*" },
    { id: "audio", label: "Audio", icon: <Music />, keywords: "sound music", accept: "audio/*" },
    { id: "file", label: "File", icon: <Paperclip />, keywords: "attachment document", accept: "" },
]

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
        id: "callout",
        label: "Callout",
        group: RICH,
        icon: <Info />,
        keywords: "note tip warning caution alert admonition",
        apply: (chain) =>
            chain.insertContent({ type: "callout", attrs: { kind: "note" }, content: [{ type: "paragraph" }] }),
    },
    {
        id: "toggle",
        label: "Collapsible",
        group: RICH,
        icon: <ChevronRight />,
        keywords: "toggle details collapse",
        apply: (chain) => chain.setDetails().updateAttributes("details", { open: true }),
    },
    {
        id: "embed",
        label: "Embed",
        group: RICH,
        icon: <Globe />,
        keywords: "youtube vimeo loom figma video link",
        apply: (chain) => chain.insertContent({ type: "embed", attrs: { url: "" } }),
    },
    {
        id: "table",
        label: "Table",
        group: RICH,
        icon: <Table />,
        keywords: "grid rows columns",
        apply: (chain) => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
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

function pickFiles(accept: string, onPick: (files: File[]) => void) {
    const input = document.createElement("input")
    input.type = "file"
    input.multiple = true
    input.accept = accept
    input.onchange = () => onPick(Array.from(input.files ?? []))
    input.click()
}

function matches(query: string, option: { label: string; id: string; keywords: string }) {
    return `${option.label} ${option.id} ${option.keywords}`.toLowerCase().includes(query.trim().toLowerCase())
}

export function slashItems(query: string, upload?: UploadFile): SuggestionItem[] {
    const blocks: SuggestionItem[] = SLASH_OPTIONS.filter((option) => matches(query, option)).map(
        ({ apply, ...option }) => ({
            ...option,
            run: (editor, range) => apply(editor.chain().focus().deleteRange(range)).run(),
        }),
    )
    const media: SuggestionItem[] = upload
        ? MEDIA_OPTIONS.filter((option) => matches(query, option)).map(({ accept, ...option }) => ({
              ...option,
              group: MEDIA,
              run: (editor, range) => {
                  editor.chain().focus().deleteRange(range).run()
                  pickFiles(accept, (files) => files.length && uploadFiles(editor, files, upload))
              },
          }))
        : []
    return [...blocks, ...media]
}
