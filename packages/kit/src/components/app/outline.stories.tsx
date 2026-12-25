import { useRef, useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { DocumentOutline, DocumentOutlineSheet, OutlineMinimap, type TocHeading } from "./outline"

const onJump = fn()

const headings: TocHeading[] = [
    { id: "freeze", level: 1, text: "Before the freeze" },
    { id: "branches", level: 2, text: "Cut the release branch" },
    { id: "notes", level: 3, text: "Write the notes" },
    { id: "ship", level: 1, text: "Ship it" },
]

const manyHeadings: TocHeading[] = Array.from({ length: 60 }, (_, index) => ({
    id: `heading-${index}`,
    level: ((index % 3) + 1) as 1 | 2 | 3,
    text: `Section ${index + 1}`,
}))

const meta = preview.meta({
    title: "Components/Outline minimap",
    tags: ["autodocs"],
    component: OutlineMinimap,
    args: { headings, active: "branches", onJump },
    render: function Render(args) {
        const [active, setActive] = useState(args.active)
        return (
            <div className="relative h-64 w-full max-w-md pl-4">
                <OutlineMinimap
                    {...args}
                    active={active}
                    onJump={(id) => {
                        args.onJump(id)
                        setActive(id)
                    }}
                />
            </div>
        )
    },
})

export const Default = meta.story({})

export const NoActive = meta.story({ args: { active: undefined } })

export const NoHeadings = meta.story({
    args: { headings: [] },
})

export const ManyHeadings = meta.story({ args: { headings: manyHeadings, active: "heading-4" } })

export const LongHeading = meta.story({
    args: {
        headings: [
            {
                id: "long",
                level: 2,
                text: "A heading so long that it can never fit inside the width of the outline panel",
            },
            ...headings,
        ],
    },
})

export const EmptyHeadingText = meta.story({ args: { headings: [{ id: "blank", level: 1, text: "" }, ...headings] } })

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})

const SECTION_TITLES = ["Before the freeze", "Cut the release branch", "Write the notes", "Ship it", "Afterwards"]
const FILLER = "The release checklist keeps every step in order so nothing is skipped under pressure. ".repeat(12)

type DocumentFixtureProps = { titles: readonly string[]; canAddSection?: boolean; hasShortLastSection?: boolean }

function DocumentFixture({ titles, canAddSection, hasShortLastSection }: DocumentFixtureProps) {
    const container = useRef<HTMLDivElement>(null)
    const [sections, setSections] = useState(titles)
    return (
        <div className="flex flex-col gap-2">
            {canAddSection && (
                <button type="button" onClick={() => setSections([...sections, "Added section"])}>
                    Add section
                </button>
            )}
            <div data-testid="scroller" className="relative h-80 overflow-auto rounded-lg ring-1 ring-line-primary">
                <div className="sticky top-2 z-10 h-0">
                    <div className="absolute top-0 right-3">
                        <DocumentOutline container={container} className="max-h-[50svh]" />
                    </div>
                </div>
                <div ref={container} className="flex flex-col gap-6 p-6 pr-16">
                    {sections.map((title, index) => (
                        <section key={title}>
                            <h2 id={title.toLowerCase().replaceAll(" ", "-")} className="font-semibold text-doc-h2">
                                {title}
                            </h2>
                            {!(hasShortLastSection && index === sections.length - 1) && (
                                <p className="text-fg-secondary">{FILLER}</p>
                            )}
                        </section>
                    ))}
                </div>
            </div>
        </div>
    )
}

export const DocumentOutlineShown = meta.story({
    render: () => <DocumentFixture titles={SECTION_TITLES} />,
})

export const DocumentOutlineHiddenWithOneHeading = meta.story({
    render: () => <DocumentFixture titles={["Only section"]} />,
})

export const DocumentOutlineAppearsWithSecondHeading = meta.story({
    render: () => <DocumentFixture titles={["Only section"]} canAddSection />,
})

export const DocumentOutlineFollowsScroll = meta.story({
    render: () => <DocumentFixture titles={SECTION_TITLES} />,
})

export const DocumentOutlineJumps = meta.story({
    render: () => <DocumentFixture titles={SECTION_TITLES} />,
})

export const DocumentOutlineMarksTheLastShortSection = meta.story({
    render: () => <DocumentFixture titles={SECTION_TITLES} hasShortLastSection />,
})

export const DocumentOutlineKeyboardJumpKeepsFocus = meta.story({
    render: () => <DocumentFixture titles={SECTION_TITLES} />,
})

type SheetFixtureProps = { titles: readonly string[] }

function SheetFixture({ titles }: SheetFixtureProps) {
    const container = useRef<HTMLDivElement>(null)
    return (
        <div className="flex flex-col items-start gap-4">
            <DocumentOutlineSheet container={container} />
            <div ref={container} className="flex flex-col gap-6">
                {titles.map((title, index) => (
                    <section key={title}>
                        <h2 id={`section-${index}`} className="font-semibold text-doc-h2">
                            {title}
                        </h2>
                        <p className="text-fg-secondary">{FILLER}</p>
                    </section>
                ))}
            </div>
        </div>
    )
}

const mobile = { viewport: { value: "mobile1", isRotated: false } }

export const Sheet = meta.story({ globals: mobile, render: () => <SheetFixture titles={SECTION_TITLES} /> })

export const SheetLongHeadings = meta.story({
    globals: mobile,
    render: () => (
        <SheetFixture
            titles={SECTION_TITLES.map((title) => `${title}, with every detail that the team needs to know`)}
        />
    ),
})
