import { useRef, useState } from "react"
import { expect, fn, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { INTERACTION_BUDGET_MS, p95ToFrameReady } from "../../test/perf"
import { DocumentOutline, OutlineMinimap, type TocHeading } from "./outline"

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

export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.tab()
        await userEvent.click(canvas.getByRole("button", { name: "Ship it" }))
        await expect(onJump).toHaveBeenCalledWith("ship")
        await expect(canvas.getByRole("button", { name: "Ship it" })).toHaveAttribute("aria-current", "location")
    },
})

export const NoActive = meta.story({ args: { active: undefined } })

export const NoHeadings = meta.story({
    args: { headings: [] },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("navigation")).toBeNull()
    },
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
    play: async ({ canvas }) => {
        const first = await canvas.findByRole("button", { name: "Before the freeze", hidden: true })
        const p95 = await p95ToFrameReady({
            prepare: () => first.blur(),
            run: () => first.focus(),
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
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
    play: async ({ canvas, userEvent }) => {
        await userEvent.tab()
        await expect(await canvas.findByRole("navigation", { name: "On this page" })).toBeVisible()
        await expect(canvas.getAllByRole("button")).toHaveLength(SECTION_TITLES.length)
        await expect(canvas.getByRole("button", { name: "Before the freeze" })).toHaveAttribute(
            "aria-current",
            "location",
        )
    },
})

export const DocumentOutlineHiddenWithOneHeading = meta.story({
    render: () => <DocumentFixture titles={["Only section"]} />,
    play: async ({ canvas }) => {
        await expect(await canvas.findByText("Only section")).toBeVisible()
        await expect(canvas.queryByRole("navigation", { name: "On this page" })).toBeNull()
    },
})

export const DocumentOutlineAppearsWithSecondHeading = meta.story({
    render: () => <DocumentFixture titles={["Only section"]} canAddSection />,
    play: async ({ canvas, userEvent }) => {
        await expect(canvas.queryByRole("navigation", { name: "On this page" })).toBeNull()
        await userEvent.click(canvas.getByRole("button", { name: "Add section" }))
        await expect(await canvas.findByRole("navigation", { name: "On this page" })).toBeVisible()
    },
})

export const DocumentOutlineFollowsScroll = meta.story({
    render: () => <DocumentFixture titles={SECTION_TITLES} />,
    play: async ({ canvas, canvasElement }) => {
        const scroller = canvasElement.querySelector("[data-testid=scroller]") as HTMLElement
        const target = canvasElement.querySelector("#write-the-notes") as HTMLElement
        scroller.scrollTop = target.offsetTop - scroller.offsetTop
        await waitFor(() =>
            expect(canvas.getByRole("button", { name: "Write the notes" })).toHaveAttribute("aria-current", "location"),
        )
    },
})

export const DocumentOutlineJumps = meta.story({
    render: () => <DocumentFixture titles={SECTION_TITLES} />,
    play: async ({ canvas, canvasElement, userEvent }) => {
        const scroller = canvasElement.querySelector("[data-testid=scroller]") as HTMLElement
        await userEvent.tab()
        await userEvent.click(canvas.getByRole("button", { name: "Cut the release branch" }))
        const heading = canvasElement.querySelector("#cut-the-release-branch") as HTMLElement
        await waitFor(() =>
            expect(heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBeLessThan(8),
        )
        await expect(canvas.getByRole("button", { name: "Cut the release branch" })).not.toHaveFocus()
    },
})

export const DocumentOutlineMarksTheLastShortSection = meta.story({
    render: () => <DocumentFixture titles={SECTION_TITLES} hasShortLastSection />,
    play: async ({ canvas, canvasElement, userEvent }) => {
        const scroller = canvasElement.querySelector("[data-testid=scroller]") as HTMLElement
        await userEvent.tab()
        await userEvent.click(canvas.getByRole("button", { name: "Afterwards" }))
        await waitFor(() =>
            expect(scroller.scrollTop + scroller.clientHeight).toBeGreaterThanOrEqual(scroller.scrollHeight - 1),
        )
        await waitFor(() =>
            expect(canvas.getByRole("button", { name: "Afterwards" })).toHaveAttribute("aria-current", "location"),
        )
    },
})

export const DocumentOutlineKeyboardJumpKeepsFocus = meta.story({
    render: () => <DocumentFixture titles={SECTION_TITLES} />,
    play: async ({ canvas, userEvent }) => {
        await userEvent.tab()
        await userEvent.tab()
        const second = canvas.getByRole("button", { name: "Cut the release branch" })
        await expect(second).toHaveFocus()
        await userEvent.keyboard("{Enter}")
        await expect(second).toHaveFocus()
    },
})
