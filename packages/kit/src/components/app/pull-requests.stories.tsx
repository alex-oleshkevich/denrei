import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import {
    type PullRequestChecks,
    type PullRequestItem,
    PullRequestLink,
    type PullRequestState,
    PullRequestsGroup,
} from "./pull-requests"

const STATES: PullRequestState[] = ["draft", "open", "merged", "closed"]
const CHECKS: (PullRequestChecks | null)[] = ["passing", "failing", "running", null]

const pullRequest = (number: number, overrides: Partial<PullRequestItem> = {}): PullRequestItem => ({
    id: String(number),
    state: "open",
    checks: "passing",
    number,
    title: "Retry webhooks with backoff",
    href: `https://github.com/acme/api/pull/${number}`,
    isLastKnown: false,
    ...overrides,
})

const everyPair = STATES.flatMap((state, stateIndex) =>
    CHECKS.map((checks, checksIndex) =>
        pullRequest(80 + stateIndex * CHECKS.length + checksIndex, {
            state,
            checks,
            title: `${state} with ${checks ?? "no"} checks`,
        }),
    ),
)

const meta = preview.meta({
    title: "Components/Pull Requests",
    component: PullRequestsGroup,
    tags: ["autodocs"],
    args: {
        pullRequests: [
            pullRequest(88),
            pullRequest(91, { state: "draft", checks: "running", title: "Show checks in the issue aside" }),
        ],
        isLoading: false,
        hasError: false,
        onRetry: fn(),
    },
    render: (args) => (
        <div className="w-64 p-2">
            <PullRequestsGroup {...args} />
        </div>
    ),
})

export const Default = meta.story({})

export const EveryStateAndChecks = meta.story({ args: { pullRequests: everyPair } })

export const LastKnownState = meta.story({
    args: {
        pullRequests: [pullRequest(88, { isLastKnown: true }), pullRequest(72, { state: "merged", isLastKnown: true })],
    },
})

export const LongTitle = meta.story({
    args: { pullRequests: [pullRequest(88, { title: "Retry webhooks with backoff ".repeat(37).slice(0, 1000) })] },
})

export const Loading = meta.story({ args: { pullRequests: [], isLoading: true } })

export const LoadError = meta.story({ args: { pullRequests: [], hasError: true } })

export const NoPullRequests = meta.story({ args: { pullRequests: [] } })

export const Dark = meta.story({ args: { pullRequests: everyPair }, globals: { theme: "dark" } })

export const Mobile = meta.story({
    args: { pullRequests: [...everyPair.slice(0, 4), pullRequest(88, { title: "Retry webhooks ".repeat(70) })] },
    render: (args) => (
        <div className="p-2">
            <PullRequestsGroup {...args} />
        </div>
    ),
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const Links = meta.story({
    render: () => (
        <div className="grid w-fit grid-cols-4 gap-3 p-2">
            {everyPair.map(({ id, ...link }) => (
                <PullRequestLink key={id} {...link} />
            ))}
        </div>
    ),
})

export const LinksDark = meta.story({ ...Links.input, globals: { theme: "dark" } })
