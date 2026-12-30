import { fn } from "storybook/test"
import type { ReferenceData, ReferenceItem } from "@/features/issues"
import { sampleImageUrl } from "@/test/session-samples"
import preview from "../../../../.storybook/preview"
import { ReferencesDialog } from "./ReferencesDialog"
import { longReferences, sampleReferences } from "./references-sample"

const withLinks = (references: readonly ReferenceData[]): ReferenceItem[] =>
    references.map((reference) => ({ ...reference, href: reference.url ?? sampleImageUrl }))

const upload = (name: string, error?: string) => ({ upload_id: name, file: new File(["text"], name), error })

const meta = preview.meta({
    title: "Blocks/Plans/References",
    component: ReferencesDialog,
    args: {
        open: true,
        onOpenChange: fn(),
        isAddingLink: false,
        onAddingLinkChange: fn(),
        items: withLinks(sampleReferences),
        uploads: [],
        isLoading: false,
        hasError: false,
        onRetry: fn(),
        onPickFiles: fn(),
        onAddFiles: fn(),
        onRetryUpload: fn(),
        onDismissUpload: fn(),
        onAddLink: fn(),
        onNameChange: fn(),
        onSummaryChange: fn(),
        onRemove: fn(),
        onActive: fn(),
    },
})

export const WithReferences = meta.story({})

export const Empty = meta.story({ args: { items: [] } })

export const OnlyFromTheProject = meta.story({
    args: { items: withLinks(sampleReferences.filter(({ is_inherited }) => is_inherited)) },
})

export const Uploading = meta.story({
    args: {
        uploads: [upload("north-depot-route.csv"), upload("ride-along.mov", "The file must be 25 MB or smaller.")],
    },
})

export const AddingALink = meta.story({ args: { isAddingLink: true } })

export const LongText = meta.story({ args: { items: withLinks(longReferences) } })

export const Loading = meta.story({ args: { items: [], isLoading: true } })

export const LoadError = meta.story({ args: { items: [], hasError: true } })

export const Narrow = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
