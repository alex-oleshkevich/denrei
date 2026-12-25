import type { RouterHistory } from "@tanstack/react-router"
import { HttpResponse, http } from "msw"
import { fn } from "storybook/test"
import { Route as ProjectIndex } from "@/routes/$workspace/projects.$key.pages.index"
import { Route as WikiIndex } from "@/routes/$workspace/wiki.index"
import { sampleUser } from "@/test/sample-data"
import { AppAt, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { HomePages } from "./HomePages"
import { manyPages, samplePage, samplePageDetail, samplePages, sampleTrashedPages } from "./pages-sample"

const onRestore = fn()
const onCreate = fn()
const OTHER_AUTHOR_ID = "01900000-0000-7000-8000-0000000000a9"
const history: { current?: RouterHistory } = {}

const listFor = (pages = samplePages, trashedPages = sampleTrashedPages) =>
    http.get("/api/workspaces/acme/pages", ({ request }) =>
        HttpResponse.json(new URL(request.url).searchParams.get("trashed") === "true" ? trashedPages : pages),
    )

const allAt = (search?: Record<string, string>) => () => (
    <AppAt to={WikiIndex.to} params={{ workspace: "acme" }} search={search} historyRef={history} user={sampleUser} />
)

const meta = preview.meta({
    title: "Pages/Pages/Home pages",
    component: HomePages,
    parameters: screen,
    beforeEach: ({ msw }) => msw.use(listFor()),
})

export const Default = meta.story({
    render: allAt(),
})

export const Mobile = meta.story({
    render: allAt(),
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const CreatedByMe = meta.story({
    render: allAt(),
    beforeEach: ({ msw }) =>
        msw.use(listFor([...samplePages, samplePage(9, { title: "Not mine", author_id: OTHER_AUTHOR_ID })])),
})

export const Empty = meta.story({
    render: allAt(),
    beforeEach: ({ msw }) => msw.use(listFor([], [])),
})

export const TrashedFilter = meta.story({
    render: allAt({ trashed: "1" }),
    beforeEach: ({ msw }) => {
        onRestore.mockClear()
        msw.use(
            http.post("/api/workspaces/acme/pages/:pageId/restore", () => {
                onRestore()
                return HttpResponse.json(samplePageDetail())
            }),
        )
    },
})

export const NoMatchClearsFilters = meta.story({
    render: allAt(),
})

export const PerfSearchThousandPages = meta.story({
    tags: ["perf", "!dev"],
    render: allAt(),
    beforeEach: ({ msw }) => msw.use(listFor(manyPages)),
})

export const LoadError = meta.story({
    render: allAt(),
    beforeEach: ({ msw }) =>
        msw.use(http.get("/api/workspaces/acme/pages", () => HttpResponse.json({ message: "Boom" }, { status: 500 }))),
})

export const UnknownProject = meta.story({
    render: () => <AppAt to={ProjectIndex.to} params={{ workspace: "acme", key: "NOPE" }} user={sampleUser} />,
})

export const NCreatesAPage = meta.story({
    render: allAt(),
    beforeEach: ({ msw }) => {
        onCreate.mockClear()
        msw.use(
            http.post("/api/workspaces/acme/pages", () => {
                onCreate()
                return HttpResponse.json(samplePageDetail())
            }),
        )
    },
})

const onTrash = fn()

export const RightClickPageRow = meta.story({
    render: allAt(),
})

export const TrashFromRowMenu = meta.story({
    render: allAt(),
    beforeEach: ({ msw }) => {
        onTrash.mockClear()
        msw.use(
            http.delete("/api/workspaces/acme/pages/:pageId", ({ params }) => {
                onTrash(params.pageId)
                return new HttpResponse(null, { status: 204 })
            }),
        )
    },
})

export const NoRowMenuInTheTrash = meta.story({
    render: allAt({ trashed: "1" }),
})
