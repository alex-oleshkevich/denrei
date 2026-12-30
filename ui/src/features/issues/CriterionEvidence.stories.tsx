import { fn } from "storybook/test"
import { sampleIssueEnvironments } from "@/features/environments/environments-sample"
import preview from "../../../.storybook/preview"
import { CriterionEvidence, type EvidenceSources } from "./CriterionEvidence"
import { type CriterionData, type CriterionEvidenceData, IssueCriteria } from "./IssueCriteria"

const PULL_REQUEST = "https://github.com/acme/mobile/pull/88"
const PREVIEW = "https://pr-88.preview.example.com"
const LONG_NOTE =
    "The retry works for new cards and for saved cards, but the provider answers with a different error code in the sandbox, so the checkout treats both codes as final."

const sources = {
    pullRequests: [
        {
            id: "pr-88",
            state: "open",
            checks: "passing",
            number: 88,
            title: "MOB-12 Retry the card payment once",
            href: PULL_REQUEST,
            isLastKnown: false,
        },
    ],
    environments: sampleIssueEnvironments.slice(0, 1).map((environment) => ({
        ...environment,
        url: PREVIEW,
        pull_request_url: PULL_REQUEST,
    })),
    references: [
        {
            reference_id: "screenshot",
            file_id: "file-1",
            url: null,
            name: "Checkout error, 375 px, dark.png",
            kind: "image",
            summary: "",
            added_by: "claude",
            href: "https://example.com/checkout.png",
        },
    ],
} satisfies EvidenceSources

const failedSources: EvidenceSources = {
    ...sources,
    pullRequests: sources.pullRequests.map((pullRequest) => ({ ...pullRequest, checks: "failing" as const })),
    environments: sources.environments.map((environment) => ({
        ...environment,
        latest_deployment: environment.latest_deployment && {
            ...environment.latest_deployment,
            status: "failed" as const,
        },
    })),
}

const passed = (criterion_id: string, text: string, evidence?: CriterionEvidenceData): CriterionData => ({
    criterion_id,
    text,
    status: "passed",
    ...evidence,
})

const pullRequest = passed("pull-request", "A failed payment is retried once", {
    evidence_url: PULL_REQUEST,
    evidence_note: "The new test payment_retries_once covers it.",
})
const note = passed("note", "The retry does not charge twice", {
    evidence_note: "I paid with two test cards and saw one charge for each.",
})
const long = passed(
    "long",
    "A person who pays with a saved card sees one clear message after the second failure and can choose another card without losing the cart",
    {
        evidence_url:
            "https://customer-acceptance-regional-payments-rollout.eu-west-1.preview.example.com/requests/req_81hs",
        evidence_note: LONG_NOTE,
    },
)

const eachKind: CriterionData[] = [
    pullRequest,
    passed("preview", "The cart keeps its items after a failed payment", { evidence_url: `${PREVIEW}/cart` }),
    passed("file", "The error message fits on a phone", {
        evidence_reference_id: "screenshot",
        evidence_note: "Taken on the preview.",
    }),
    passed("link", "The payment provider accepts the retry header", {
        evidence_url: "https://dashboard.example.com/requests/req_81hs",
        evidence_note: "The sandbox answered 200.",
    }),
    note,
    { criterion_id: "open", text: "The support team gets a message after the second failure", status: "open" },
]

const meta = preview.meta({
    title: "Blocks/Issues/Criterion evidence",
    component: IssueCriteria,
    args: {
        criteria: eachKind,
        sources,
        isAdding: false,
        onAddingChange: fn(),
        onEditingChange: fn(),
        onAdd: fn(),
        onEdit: fn(),
        onMark: fn(),
        onFocusChange: fn(),
        getActions: () => [{ id: "criterion-delete", label: "Delete criterion", onSelect: fn() }],
    },
    decorators: [
        (Story) => (
            <div className="@container/panel mx-auto flex w-full max-w-3xl flex-col">
                <Story />
            </div>
        ),
    ],
})

export const EachKind = meta.story({})
export const RedProof = meta.story({ args: { sources: failedSources } })
export const WithoutEvidence = meta.story({
    args: { criteria: eachKind.map(({ criterion_id, text, status }) => ({ criterion_id, text, status })) },
})
export const LongText = meta.story({ args: { criteria: [long] } })
export const SourcesLoading = meta.story({ args: { sources: {} } })
export const RemovedReference = meta.story({
    args: {
        criteria: [
            passed("removed-note", "The note stays when its file is removed", {
                evidence_reference_id: "gone",
                evidence_note: "Taken on the preview.",
            }),
            passed("removed", "Nothing shows without a note", { evidence_reference_id: "gone" }),
        ],
    },
})

const openPopover = (criterion: CriterionData, evidenceSources: EvidenceSources = sources) => ({
    render: () => (
        <div className="flex justify-end p-2">
            <CriterionEvidence criterion={criterion} sources={evidenceSources} defaultOpen />
        </div>
    ),
})

export const PopoverOpen = meta.story(openPopover(pullRequest))
export const PopoverOpenRedProof = meta.story(openPopover(pullRequest, failedSources))
export const PopoverOpenNote = meta.story(openPopover(note))
export const PopoverOpenLongText = meta.story(openPopover(long))
export const PopoverOpenUnsafeLink = meta.story(
    openPopover(
        passed("unsafe", "An unsafe link shows as text", { evidence_url: "javascript:alert(document.cookie)" }),
    ),
)
