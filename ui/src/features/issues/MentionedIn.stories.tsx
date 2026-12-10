import { QueryClientProvider } from "@tanstack/react-query"
import { delay, HttpResponse, http } from "msw"
import { expect } from "storybook/test"
import { queryClient } from "@/lib/query-client"
import { sampleIssue } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { MentionedIn } from "./MentionedIn"

const MENTIONED_IN_URL = "/api/workspaces/:slug/projects/:projectId/issues/:issueId/mentioned-in"
const LOAD_MS = 100

const mentions = [
    { issue_id: "m1", key: "MOB-3", title: "Checkout fails on Safari" },
    { issue_id: "m2", key: "MOB-9", title: "Payment retries double charge" },
]

const meta = preview.meta({
    title: "Blocks/Issues/Mentioned in",
    component: MentionedIn,
    args: { workspace: "acme", projectId: sampleIssue.project_id, issueId: sampleIssue.issue_id },
    decorators: [
        (Story) => (
            <QueryClientProvider client={queryClient}>
                <div className="@container/panel mx-auto flex w-full max-w-3xl flex-col p-4">
                    <Story />
                </div>
            </QueryClientProvider>
        ),
    ],
    beforeEach({ msw }) {
        queryClient.clear()
        msw.use(http.get(MENTIONED_IN_URL, () => HttpResponse.json({ pages: [], issues: mentions, epics: [] })))
    },
})

export const WithMentions = meta.story({
    play: async ({ canvas }) => {
        const section = await canvas.findByRole("region", { name: "Mentioned in" })
        await expect(section).toHaveTextContent("MOB-3 Checkout fails on Safari")
        await expect(canvas.getByRole("link", { name: /MOB-9/ })).toHaveAttribute("href", "/acme/issue/MOB-9")
        await expect(section).not.toHaveTextContent(/\d+ (issues|mentions)/)
    },
})

export const WithPages = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.get(MENTIONED_IN_URL, () =>
                HttpResponse.json({
                    pages: [
                        { page_id: "11111111-1111-4111-8111-111111111111", title: "Roadmap", icon: null, home: "wiki" },
                    ],
                    issues: mentions,
                    epics: [],
                }),
            ),
        )
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: "Roadmap" })).toHaveAttribute(
            "href",
            "/acme/pages/roadmap-11111111-1111-4111-8111-111111111111",
        )
    },
})

export const WithEpic = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.get(MENTIONED_IN_URL, () =>
                HttpResponse.json({
                    pages: [],
                    issues: [],
                    epics: [{ epic_id: "22222222-2222-4222-8222-222222222222", title: "Launch", home: "MOB" }],
                }),
            ),
        )
    },
    play: async ({ canvas }) => {
        await expect(await canvas.findByRole("link", { name: "Launch" })).toHaveAttribute(
            "href",
            "/acme/projects/MOB/epics/22222222-2222-4222-8222-222222222222",
        )
    },
})

// GIVEN no issue mentions this one
// THEN nothing renders
export const Empty = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.get(MENTIONED_IN_URL, async () => {
                await delay(LOAD_MS)
                return HttpResponse.json({ pages: [], issues: [], epics: [] })
            }),
        )
    },
    play: async ({ canvasElement }) => {
        await new Promise((resolve) => setTimeout(resolve, LOAD_MS * 3))
        await expect(canvasElement.querySelector("section")).toBeNull()
        await expect(canvasElement.textContent).not.toContain("Mentioned in")
    },
})

export const LongTitles = meta.story({
    beforeEach({ msw }) {
        msw.use(
            http.get(MENTIONED_IN_URL, () =>
                HttpResponse.json({
                    pages: [],
                    epics: [],
                    issues: mentions.map((mention) => ({
                        ...mention,
                        title: `${mention.title} and a very long continuation that keeps going past the edge of the column`,
                    })),
                }),
            ),
        )
    },
})

export const Mobile = meta.story({
    decorators: [
        (Story) => (
            <div className="@container/panel w-[375px]">
                <Story />
            </div>
        ),
    ],
})
