import { Button } from "@denrei/kit/components/ui/button"
import { Editor } from "@tiptap/core"
import { StarterKit } from "@tiptap/starter-kit"
import { type ComponentType, useRef, useState } from "react"
import { fn, spyOn } from "storybook/test"
import preview from "../.storybook/preview"
import BlockHandle from "./block-handle"
import { DocumentEditor } from "./DocumentEditor"
import { chipFor, HOSTILE_BODIES, PAGE_REFERENCE, REFERENCES, renderByName } from "./test/sample-data"
import { IMAGE_ID, MEDIA_MARKDOWN, resolveSampleFile, uploadSampleFile } from "./test/sample-files"
import type { ReferenceSource } from "./types"

const PERF_BLOCK_COUNT = 500
const PERF_REFERENCE_EVERY = 10

const LONG_CONTENT = `# Release checklist for the spring update

The spring update ships the new onboarding flow, the reworked billing page and a long list of fixes. This document lists what has to happen before the release goes out, who owns each step and what we check afterwards.

## Before the release

- [x] Freeze the release branch
- [x] Run the full regression suite on staging
- [ ] Update the changelog with every user-facing change
- [ ] Send the release notes to support

1. Tag the release commit.
2. Build the production images.
3. Roll out to ten percent of the workspaces, then watch the error rate for an hour.

> If the error rate rises above the baseline, stop the rollout and page the on-call engineer.

### Commands

\`\`\`sh
git tag -a v4.2.0 -m "Spring update"
git push origin v4.2.0
\`\`\`

Use \`just deploy-dev\` for a dry run first. A very long unbroken token such as https://example.com/releases/spring-update/checklists/production/rollout-plan-with-a-very-long-path must wrap.

---

## After the release

Check the dashboards, read the support queue and write a short summary of what went well and what did not.

- [ ] Write the summary
- [ ] Close the release issue`

const PERF_CONTENT = Array.from({ length: PERF_BLOCK_COUNT }, (_, index) =>
    index % PERF_REFERENCE_EVERY === 0
        ? `Paragraph ${index + 1} asks [[user:u1]] about [[issue:i1]].`
        : `Paragraph ${index + 1} of a long document, with **bold** and *italic* text.`,
).join("\n\n")

const BLOCKS = "First paragraph\n\n## Second heading\n\nThird paragraph"

const withGutter = (Story: ComponentType) => (
    <div className="pl-8">
        <Story />
    </div>
)

const renderByHandle = chipFor((person) => person.handle)

const REFERENCED = "Ask [[user:u1]] about [[issue:i1]] and [[issue:i2]]. [[user:gone]] left the team."

const meta = preview.meta({
    component: DocumentEditor,
    title: "Components/Document editor",
    tags: ["autodocs"],
    args: {
        value: "# Title\n\nSome **bold** text",
        onCommit: fn(),
        placeholder: "Add description…",
        minHeight: "10rem",
        "aria-label": "Description",
        upload: uploadSampleFile,
        resolveFile: resolveSampleFile,
    },
})

export const Default = meta.story({})

const DIAGRAM_VALUE = "```mermaid\nflowchart LR\n    A --> B\n```\n\nAfter the diagram"

export const Diagram = meta.story({
    args: { value: DIAGRAM_VALUE },
})

export const NewDiagramOpensInEditMode = meta.story({
    args: { value: "" },
})

export const DiagramDark = meta.story({ ...Diagram.input, name: "Diagram dark", globals: { theme: "dark" } })

export const DiagramReadOnly = meta.story({
    name: "Diagram read only",
    args: { value: DIAGRAM_VALUE, editable: false },
})

export const ColorCode = meta.story({
    name: "Color code",
    args: { value: "Brand `#3b82f6`, plain `npm run dev`" },
})

export const Empty = meta.story({
    args: { value: "" },
})

export const EmptyWithPlaceholder = meta.story({
    name: "Empty with placeholder",
    args: { value: "" },
})

export const EmptyWithPlaceholderMobile = meta.story({
    ...EmptyWithPlaceholder.input,
    name: "Empty with placeholder mobile",
    args: {
        value: "",
        placeholder: "Describe the problem, the steps to reproduce it and what you expected to happen instead",
    },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const ReadOnly = meta.story({
    name: "Read only",
    args: { editable: false, value: LONG_CONTENT },
})

export const LongContent = meta.story({
    args: { value: LONG_CONTENT },
})

export const SlashMenu = meta.story({
    name: "Slash menu",
    args: { value: "" },
})

export const SlashTurnsIntoList = meta.story({
    name: "Slash turns into list",
    args: { value: "" },
})

export const SlashTabPicks = meta.story({
    name: "Slash tab picks",
    args: { value: "" },
})

export const SlashClickPicks = meta.story({
    name: "Slash click picks",
    args: { value: "" },
})

export const SlashOutsideClick = meta.story({
    name: "Slash outside click",
    args: { value: "" },
})

export const SlashInCode = meta.story({
    name: "Slash in code",
    args: { value: "" },
})

export const SlashEscape = meta.story({
    name: "Slash escape",
    args: { value: "" },
})

export const SlashReadOnly = meta.story({
    name: "Slash read only",
    args: { editable: false, value: "Read only text" },
})

export const References = meta.story({
    args: { value: REFERENCED, references: REFERENCES, renderReference: renderByName },
})

export const ReferenceMention = meta.story({
    name: "Reference mention",
    args: { value: "", references: REFERENCES, renderReference: renderByName },
})

export const PageLinkTrigger = meta.story({
    name: "Page link trigger",
    args: { value: "", references: [PAGE_REFERENCE], renderReference: renderByName },
})

export const PageLinkUndo = meta.story({
    name: "Page link undo",
    args: { value: "", references: [PAGE_REFERENCE], renderReference: renderByName },
})

export const PageLinkTriggerDark = meta.story({
    ...PageLinkTrigger.input,
    name: "Page link trigger dark",
    globals: { theme: "dark" },
})

export const PageLinkTriggerMobile = meta.story({
    ...PageLinkTrigger.input,
    name: "Page link trigger mobile",
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const PageLinkNoMatch = meta.story({
    name: "Page link no match",
    args: { value: "", references: [PAGE_REFERENCE], renderReference: renderByName },
})

export const ReferenceAutolink = meta.story({
    name: "Reference autolink",
    args: { value: "", references: REFERENCES, renderReference: renderByName },
})

export const ReferencesAfterMount = meta.story({
    name: "References after mount",
    args: { value: "", renderReference: renderByName },
    render: function Render(args) {
        const [references, setReferences] = useState<readonly ReferenceSource[]>()
        return (
            <div className="flex flex-col items-start gap-3">
                <Button variant="outline" onClick={() => setReferences(REFERENCES)}>
                    Turn on references
                </Button>
                <DocumentEditor {...args} references={references} />
            </div>
        )
    },
})

export const ReferencesInCode = meta.story({
    name: "References in code",
    args: {
        value: "Inline `[[user:u1]]` stays text.\n\n```\n[[issue:i1]]\n```",
        references: REFERENCES,
        renderReference: renderByName,
    },
})

export const ReferenceRendererSwap = meta.story({
    name: "Reference renderer swap",
    args: { value: "Ask [[user:u1]] today", references: REFERENCES },
    render: function Render(args) {
        const [byHandle, setByHandle] = useState(false)
        return (
            <div className="flex flex-col items-start gap-3">
                <Button
                    variant="outline"
                    aria-pressed={byHandle}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setByHandle(!byHandle)}
                >
                    Show handles
                </Button>
                <DocumentEditor {...args} renderReference={byHandle ? renderByHandle : renderByName} />
            </div>
        )
    },
})

export const HostileBody = meta.story({
    name: "Hostile body",
    render: function Render(args) {
        const [isOpen, setIsOpen] = useState(false)
        const editors = isOpen
            ? Object.entries(HOSTILE_BODIES).map(([name, body]) => (
                  <DocumentEditor key={name} {...args} value={body} aria-label={name} />
              ))
            : null
        return (
            <div className="flex flex-col gap-3">
                <Button variant="outline" className="self-start" onClick={() => setIsOpen(true)}>
                    Open bodies
                </Button>
                {editors}
            </div>
        )
    },
})

const blockStory = { args: { value: BLOCKS }, decorators: [withGutter] }

export const BlockHandleOnHover = meta.story({
    name: "Block handle on hover",
    ...blockStory,
})

export const BlockMenuOpen = meta.story({
    name: "Block menu open",
    ...blockStory,
})

export const BlockMoveDown = meta.story({
    name: "Block move down",
    ...blockStory,
})

export const BlockTurnInto = meta.story({
    name: "Block turn into",
    ...blockStory,
})

export const BlockDrag = meta.story({
    name: "Block drag",
    ...blockStory,
})

export const BlockHandleAfterDrag = meta.story({
    name: "Block handle after drag",
    ...blockStory,
})

export const BlockHandleFollowsCaret = meta.story({
    name: "Block handle follows caret",
    ...blockStory,
})

export const BlockHandleKeyboard = meta.story({
    name: "Block handle keyboard",
    ...blockStory,
})

const HEADINGS = "# Release plan\n\n## Ship it\n\nText\n\n## Ship it\n\nMore text"

export const HeadingsGetUniqueIds = meta.story({
    args: { value: HEADINGS },
})

export const HeadingIdFollowsTheText = meta.story({
    args: { value: HEADINGS },
})

export const HashScrollsToHeading = meta.story({
    args: { value: `${"Filler paragraph\n\n".repeat(60)}## Last section\n\nEnd` },
    beforeEach: () => {
        history.replaceState(null, "", "#last-section")
        return () => history.replaceState(null, "", location.pathname + location.search)
    },
})

export const HeadingCopyLink = meta.story({
    ...blockStory,
    beforeEach: () => {
        const writeText = spyOn(navigator.clipboard, "writeText").mockResolvedValue()
        return () => writeText.mockRestore()
    },
})

export const ParagraphHasNoCopyLink = meta.story({
    ...blockStory,
})

export const AddBlockBelow = meta.story({
    ...blockStory,
})

export const AddBlockBelowPicksABlock = meta.story({
    ...blockStory,
})

export const AddBlockBelowNotTabbable = meta.story({
    ...blockStory,
})

export const BlockHandleTouch = meta.story({
    name: "Block handle touch",
    ...blockStory,
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const HandlesOff = meta.story({
    name: "Handles off",
    args: { value: BLOCKS, handles: false },
    decorators: [withGutter],
})

function UnmountedHandle() {
    const container = useRef<HTMLDivElement>(null)
    const [editor] = useState(() => new Editor({ element: null, extensions: [StarterKit], content: "<p>Text</p>" }))
    return (
        <div ref={container} data-testid="unmounted">
            <BlockHandle editor={editor} container={container} commit={() => undefined} />
        </div>
    )
}

export const HandleBeforeMount = meta.story({
    name: "Handle before mount",
    render: () => <UnmountedHandle />,
})

export const PerfTyping = meta.story({
    tags: ["perf", "!dev"],
    args: { value: PERF_CONTENT, references: REFERENCES, renderReference: renderByName },
})

const CODE_LINE_COUNT = 200
const LIVE_CODE_LINE_COUNT = 33

const fence = (language: string, code: string) => `\`\`\`${language}\n${code}\n\`\`\``

const TS_CODE = fence("ts", "export async function charge(id: string) {\n    return await retry(() => pay(id), 2)\n}")
const RUST_CODE = fence("rust", 'fn main() {\n    let retries: u32 = 2;\n    println!("retry {retries} times");\n}')
const LONG_LINE_CODE = fence("ts", `const url = "${"https://example.com/".repeat(12)}"`)
const codeLines = (count: number) =>
    fence(
        "ts",
        Array.from({ length: count }, (_, line) => `const value${line} = compute(${line}, "${line}")`).join("\n"),
    )
const BIG_CODE = codeLines(CODE_LINE_COUNT)
const LIVE_CODE = codeLines(LIVE_CODE_LINE_COUNT)

const codeStory = (markdown: string) => ({
    args: { value: markdown },
})

const plainCodeStory = (markdown: string) => ({
    args: { value: markdown },
})

export const CodeTypescript = meta.story({ name: "Code typescript", ...codeStory(TS_CODE) })

export const CodeTypescriptDark = meta.story({
    ...CodeTypescript.input,
    name: "Code typescript dark",
    globals: { theme: "dark" },
})

export const CodeRust = meta.story({ name: "Code rust", ...codeStory(RUST_CODE) })

export const CodeRustDark = meta.story({ ...CodeRust.input, name: "Code rust dark", globals: { theme: "dark" } })

export const CodeUnknownLanguage = meta.story({
    name: "Code unknown language",
    ...plainCodeStory(fence("brainfuck", "+++[>++<-]")),
})

export const CodeNoLanguage = meta.story({ name: "Code no language", ...plainCodeStory(fence("", "plain text")) })

export const CodeLongLine = meta.story({
    name: "Code long line",
    args: { value: LONG_LINE_CODE },
})

export const PerfCodeTyping = meta.story({
    tags: ["perf", "!dev"],
    args: { value: BIG_CODE },
})

export const PerfCodeTypingLive = meta.story({
    tags: ["perf", "!dev"],
    args: { value: LIVE_CODE },
})

const mediaArgs = () => ({
    value: "",
    resolveFile: resolveSampleFile,
    upload: fn(async () => ({ file_id: IMAGE_ID })),
})

export const Media = meta.story({
    args: { value: MEDIA_MARKDOWN, resolveFile: resolveSampleFile, onCommit: fn() },
})

export const MediaPaste = meta.story({
    name: "Media paste",
    args: mediaArgs(),
})

export const MediaDrop = meta.story({
    name: "Media drop",
    args: mediaArgs(),
})

export const MediaSlashPicker = meta.story({
    name: "Media slash picker",
    args: mediaArgs(),
})

export const MediaWithoutUpload = meta.story({
    name: "Media without upload",
    args: { value: "", upload: undefined },
})

export const MediaUploadFails = meta.story({
    name: "Media upload fails",
    args: { ...mediaArgs(), upload: fn(async () => Promise.reject(new Error("offline"))) },
})

export const MediaBackspaceRemoves = meta.story({
    name: "Media backspace removes",
    args: { value: `![mountains.svg](file:${IMAGE_ID})`, resolveFile: resolveSampleFile },
})

const CALLOUTS = `> [!NOTE]
> Retries are capped at **two** attempts.

> [!TIP]
> Run \`just deploy-dev\` for a dry run.

> [!WARNING]
> The second call has no token.

> [!CAUTION]
> Do not ship before the bank confirms.
>
> - not on Fridays`

const VIDEO_URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"

export const Embed = meta.story({
    args: { value: `Before\n\n${VIDEO_URL}\n\nAfter`, onCommit: fn() },
})

export const EmbedDark = meta.story({ ...Embed.input, name: "Embed dark", globals: { theme: "dark" } })

export const EmbedPaste = meta.story({
    name: "Embed paste",
    args: { value: "", onCommit: fn() },
})

export const PasteHostileMarkdown = meta.story({
    name: "Paste hostile markdown",
    args: { value: "", onCommit: fn() },
})

export const PasteFlushesEarlierEdits = meta.story({
    name: "Paste flushes earlier edits",
    args: { value: "", onCommit: fn() },
})

export const EmbedKeepAsLink = meta.story({
    name: "Embed keep as link",
    args: { value: "" },
})

export const EmbedPromptEndsOnTyping = meta.story({
    name: "Embed prompt ends on typing",
    args: { value: "" },
})

export const EmbedPasteOtherLinkStaysText = meta.story({
    name: "Embed paste other link stays text",
    args: { value: "", onCommit: fn() },
})

export const SlashMenuWithSpace = meta.story({
    name: "Slash menu with space",
    args: { value: "" },
})

export const EmbedSlash = meta.story({
    name: "Embed slash",
    args: { value: "", onCommit: fn() },
})

export const EmbedDeleteByToolbar = meta.story({
    name: "Embed delete by toolbar",
    args: { value: VIDEO_URL },
})

const TOGGLES = `<details>
<summary>Why do saved cards fail?</summary>

The bank asks for a second check, and the retry has no token.

- first
- second
  - nested

</details>

<details>
<summary>Closed by default</summary>

Hidden body

</details>`

const CODE = '```rust\nfn main() {\n    println!("hi");\n}\n```\n\n```\nno language\n```'

export const Callouts = meta.story({
    args: { value: CALLOUTS },
})

export const CalloutsDark = meta.story({ ...Callouts.input, name: "Callouts dark", globals: { theme: "dark" } })

export const CalloutKindChange = meta.story({
    name: "Callout kind change",
    args: { value: "> [!NOTE]\n> Body" },
})

export const SlashInsertsCallout = meta.story({
    name: "Slash inserts callout",
    args: { value: "" },
})

export const Collapsibles = meta.story({
    args: { value: TOGGLES },
})

export const CollapsiblesDark = meta.story({
    ...Collapsibles.input,
    name: "Collapsibles dark",
    globals: { theme: "dark" },
})

export const CollapsibleOpensByKeyboard = meta.story({
    name: "Collapsible opens by keyboard",
    args: { value: TOGGLES },
})

export const SlashInsertsCollapsible = meta.story({
    name: "Slash inserts collapsible",
    args: { value: "" },
})

export const CodeBlocks = meta.story({
    args: { value: CODE },
})

export const CodeBlocksDark = meta.story({ ...CodeBlocks.input, name: "Code blocks dark", globals: { theme: "dark" } })

export const CodeLanguageMenuOpen = meta.story({
    name: "Code language menu open",
    args: { value: CODE },
})

export const CodeLanguageChange = meta.story({
    name: "Code language change",
    args: { value: CODE },
})

export const CodeCopied = meta.story({
    name: "Code copied",
    args: { value: CODE },
})

const PERF_RICH_COUNT = 5

const PERF_RICH_CONTENT = `${PERF_CONTENT}\n\n${Array.from({ length: PERF_RICH_COUNT }, (_, index) => `${CALLOUTS}\n\n${TOGGLES}\n\n${CODE}\n\nParagraph ${index}`).join("\n\n")}`

export const PerfRichBlocksTyping = meta.story({
    tags: ["perf", "!dev"],
    args: { value: PERF_RICH_CONTENT },
})

const TABLE_MARKDOWN = "| Name    | Count |\n| ------- | ----- |\n| retries | 2     |\n| ids     | 14    |"

export const Tables = meta.story({
    args: { value: TABLE_MARKDOWN },
})

export const TablesDark = meta.story({ ...Tables.input, name: "Tables dark", globals: { theme: "dark" } })

export const TableScrollsOnNarrowScreens = meta.story({
    name: "Table scrolls on narrow screens",
    args: {
        value: `| ${"Column | ".repeat(8)}\n| ${"--- | ".repeat(8)}\n| ${"A very long cell value | ".repeat(8)}`,
    },
    decorators: [(Story) => <div style={{ width: 375 }}>{Story()}</div>],
})

export const SlashInsertsTable = meta.story({
    name: "Slash inserts table",
    args: { value: "" },
})

export const TableAddsRowByKeyboard = meta.story({
    name: "Table adds row by keyboard",
    args: { value: TABLE_MARKDOWN },
})
