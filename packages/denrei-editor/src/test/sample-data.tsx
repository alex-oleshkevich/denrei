import { Person } from "@denrei/kit/components/app/people"
import { CircleDot, FileText } from "lucide-react"
import { ReferenceChip } from "../ReferenceChip"
import type { ReferenceSource, RenderReference } from "../types"

const HOSTILE_DEPTH = 10_000
const HOSTILE_STRONG_COUNT = 3000

const PEOPLE = [
    { id: "u1", name: "Mira Chen", handle: "mira" },
    { id: "u2", name: "Milo Park", handle: "milo" },
    { id: "u3", name: "Sam Rivera", handle: "sam" },
]

const ISSUES = [
    { id: "i1", key: "PAY-1", title: "Card payments fail on retry" },
    {
        id: "i2",
        key: "PAY-2",
        title: "Refund emails are missing the amount when the payment was split across two cards",
    },
]

export const HOSTILE_BODIES = {
    emphasis: `${"*".repeat(HOSTILE_DEPTH * 2)}a${"*".repeat(HOSTILE_DEPTH * 2)}`,
    quotes: `${">".repeat(HOSTILE_DEPTH)} a`,
    strong: "**a ".repeat(HOSTILE_STRONG_COUNT),
}

const matches = (text: string, query: string) => text.toLowerCase().includes(query.toLowerCase())

const avatar = (name: string) => <Person person={{ name, hue: "indigo" }} size={16} />

export const REFERENCES: readonly ReferenceSource[] = [
    {
        trigger: "@",
        label: "Mention someone",
        empty: "No matching people",
        search: (query) =>
            PEOPLE.filter((person) => matches(person.name, query)).map((person) => ({
                kind: "user",
                id: person.id,
                label: person.name,
                icon: avatar(person.name),
            })),
    },
    {
        trigger: "#",
        label: "Insert reference",
        empty: "No matching issues",
        search: (query) =>
            ISSUES.filter((issue) => matches(`${issue.key} ${issue.title}`, query)).map((issue) => ({
                kind: "issue",
                id: issue.id,
                label: issue.title,
                hint: issue.key,
                icon: <CircleDot />,
                group: "Issues",
            })),
        autolink: {
            pattern: /\b[A-Z][A-Z0-9]{1,4}-\d+$/,
            accept: (key) => {
                const issue = ISSUES.find((candidate) => candidate.key === key)
                return issue && { kind: "issue", id: issue.id }
            },
        },
    },
]

const PAGES = [
    { id: "p1", title: "Run the release checklist" },
    { id: "p2", title: "Runbook for payment incidents" },
    { id: "p3", title: "Onboarding guide" },
]

const PAGE_SEARCH_DELAY_MS = 150

export const PAGE_REFERENCE: ReferenceSource = {
    trigger: "[[",
    allowSpaces: true,
    label: "Link a page",
    empty: "No matching pages",
    search: async (query) => {
        await new Promise((resolve) => setTimeout(resolve, PAGE_SEARCH_DELAY_MS))
        return PAGES.filter((page) => matches(page.title, query)).map((page) => ({
            kind: "page",
            id: page.id,
            label: page.title,
            icon: <FileText />,
        }))
    },
}

export function chipFor(label: (person: (typeof PEOPLE)[number]) => string): RenderReference {
    return ({ kind, id }) => {
        const person = kind === "user" ? PEOPLE.find((candidate) => candidate.id === id) : undefined
        const issue = kind === "issue" ? ISSUES.find((candidate) => candidate.id === id) : undefined
        const page = kind === "page" ? PAGES.find((candidate) => candidate.id === id) : undefined
        if (page) return <ReferenceChip label={page.title} icon={<FileText />} />
        if (person) return <ReferenceChip label={label(person)} person icon={avatar(person.name)} />
        if (issue) return <ReferenceChip label={issue.title} icon={<CircleDot />} />
        return <ReferenceChip label={id} missing />
    }
}

export const renderByName = chipFor((person) => person.name)
