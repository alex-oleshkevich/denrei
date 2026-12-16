import preview from "../../../.storybook/preview"
import { PageAside } from "./PageAside"
import { sampleAuthor, samplePageDetail } from "./pages-sample"

const meta = preview.meta({
    title: "Blocks/Pages/PageAside",
    component: PageAside,
    args: { page: samplePageDetail(), author: sampleAuthor, workspace: "acme" },
    decorators: [
        (Story) => (
            <div className="w-72 p-4">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const WithEpics = meta.story({
    args: {
        page: samplePageDetail({
            epics: [
                { epic_id: "e1", project_id: "p1", home: "MOB", title: "Offline sync", hue: "indigo" },
                { epic_id: "e2", project_id: "p1", home: "MOB", title: "Store review", hue: "indigo" },
            ],
        }),
    },
})

export const AuthorLeft = meta.story({
    args: { author: undefined },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const WithLinkedFrom = meta.story({
    args: {
        linkedFrom: {
            pages: [{ page_id: "11111111-1111-4111-8111-111111111111", title: "Roadmap", icon: "🗺️", home: "wiki" }],
            issues: [{ issue_id: "i1", key: "MOB-1", title: "Checkout fails" }],
            epics: [{ epic_id: "e1", title: "Offline sync", home: "MOB" }],
        },
    },
})
