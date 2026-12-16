import { ReferenceChip, type ReferenceSource } from "@denrei/editor"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageDocument } from "./PageDocument"
import { LONG_PAGE_TITLE, samplePageDetail } from "./pages-sample"
import { captureTitleKeys } from "./title-draft"

const pageSource: ReferenceSource = {
    trigger: "[[",
    label: "Pages",
    empty: "No pages found",
    allowSpaces: true,
    search: (query) =>
        [{ kind: "page", id: "p2", label: "Runbook", hint: "wiki" }].filter((item) =>
            item.label.toLowerCase().includes(query.toLowerCase()),
        ),
}

const mentionSource: ReferenceSource = {
    trigger: "@",
    label: "Mention someone",
    empty: "No matching people",
    search: () => [{ kind: "user", id: "u1", label: "Ana Kim" }],
}

const issueSource: ReferenceSource = {
    trigger: "#",
    label: "Reference an issue",
    empty: "No matching issues",
    search: () => [{ kind: "issue", id: "i1", label: "Checkout fails", hint: "MOB-3" }],
}

const meta = preview.meta({
    title: "Blocks/Pages/PageDocument",
    component: PageDocument,
    args: {
        page: samplePageDetail(),
        references: [mentionSource, issueSource, pageSource],
        renderReference: (reference) => <ReferenceChip label={reference.id} />,
        upload: () => Promise.resolve({ file_id: "f1" }),
        resolveFile: () => Promise.resolve(undefined),
        onChange: fn(),
        onReload: fn(),
        onCopyMine: fn(),
    },
    parameters: { layout: "fullscreen" },
    decorators: [
        (Story) => (
            <div className="@container/main h-svh overflow-auto">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const SavesBodyOnBlur = meta.story({})

export const UnchangedBodySendsNothing = meta.story({})

export const TitleSavesOnBlur = meta.story({})

export const EnterSavesTitle = meta.story({})

export const EscapeKeepsTitle = meta.story({})

export const NewPageSelectsTitle = meta.story({
    args: { page: samplePageDetail({ title: "Untitled", icon: null, body: "", discardable: true }) },
})

export const ClickingFocusedUntitledKeepsSelection = meta.story({
    args: { page: samplePageDetail({ title: "Untitled", icon: null, body: "", discardable: true }) },
})

export const TitleSavesWhileTyping = meta.story({})

export const KeysTypedBeforeMountFillTitle = meta.story({
    args: { page: samplePageDetail({ title: "Untitled", icon: null, body: "", discardable: true }) },
    beforeEach: () => {
        captureTitleKeys()
        for (const key of "Plan") window.dispatchEvent(new KeyboardEvent("keydown", { key }))
    },
})

export const EmptyBodyShowsHint = meta.story({
    args: { page: samplePageDetail({ body: "" }) },
})

const LONG_LINE = "x".repeat(160)
const LONG_URL = `https://example.com/${"segment/".repeat(25)}`
const LONG_BODY = `\`\`\`\n${LONG_LINE}\n\`\`\`\n\n${LONG_URL}`

export const LongUnbrokenBodyMobile = meta.story({
    args: { page: samplePageDetail({ body: LONG_BODY }) },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const EmptyBodyKeepsColumnWidth = meta.story({
    args: { page: samplePageDetail({ body: "" }) },
})

export const FullWidthFillsTheContainer = meta.story({
    args: { page: samplePageDetail({ full_width: true }) },
})

export const FullWidthBeatsTheDefaultColumnBesideProperties = meta.story({
    args: { page: samplePageDetail({ full_width: true }) },
    decorators: [
        (Story) => (
            <div className="@container/main w-188">
                <Story />
            </div>
        ),
    ],
})

export const FullWidthMobile = meta.story({
    args: { page: samplePageDetail({ full_width: true, body: LONG_BODY }) },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const PickersOpenInBody = meta.story({
    args: { page: samplePageDetail({ body: "" }) },
})

export const PickIcon = meta.story({
    args: { page: samplePageDetail({ icon: null }) },
})

export const RemoveIcon = meta.story({})

export const NoEmojiMatch = meta.story({})

export const Conflict = meta.story({
    args: { conflict: { message: "This page changed since version 3.", version: 4, body: "Their text" } },
})

export const ConflictHoldsSaves = meta.story({
    args: { conflict: { message: "This page changed since version 3.", version: 4, body: "Their text" } },
})

export const Trashed = meta.story({
    args: { page: samplePageDetail({ deleted_at: "2026-12-05T09:00:00Z" }) },
})

export const LongTitle = meta.story({
    args: { page: samplePageDetail({ title: LONG_PAGE_TITLE }) },
})

export const PerfTitleKeystroke = meta.story({
    tags: ["perf", "!dev"],
})

export const PerfPickerOpen = meta.story({
    tags: ["perf", "!dev"],
    args: { page: samplePageDetail({ body: "" }) },
})

export const EmptyPageFocusesOnClickBelow = meta.story({
    args: { page: samplePageDetail({ body: "" }) },
})

export const ContentPageFocusesAtEndOnClickBelow = meta.story({})

export const TrashedPageIgnoresClickBelow = meta.story({
    args: { page: samplePageDetail({ body: "", deleted_at: "2026-12-05T09:00:00Z" }) },
})

const FILLER = "Each step keeps the release moving and names who owns it.\n\n".repeat(14)
const OUTLINE_BODY = ["Before the freeze", "Cut the release branch", "Write the notes", "Ship it"]
    .map((title) => `## ${title}\n\n${FILLER}`)
    .join("")

export const OutlineOnTheRightEdge = meta.story({
    args: { page: samplePageDetail({ body: OUTLINE_BODY }) },
})

export const OutlineJumpsToHeading = meta.story({
    args: { page: samplePageDetail({ body: OUTLINE_BODY }) },
})

export const OutlineHiddenWithOneHeading = meta.story({
    args: { page: samplePageDetail({ body: `## Only section\n\n${FILLER}` }) },
})

export const OutlineHiddenOnPhone = meta.story({
    args: { page: samplePageDetail({ body: OUTLINE_BODY }) },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const OutlineDark = meta.story({
    args: { page: samplePageDetail({ body: OUTLINE_BODY }) },
    globals: { theme: "dark" },
})

export const NoIconStaysQuiet = meta.story({
    args: { page: samplePageDetail({ icon: null }) },
})

export const IconStaysVisible = meta.story({})

export const AddBlockButtonHiddenWhenNarrow = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
