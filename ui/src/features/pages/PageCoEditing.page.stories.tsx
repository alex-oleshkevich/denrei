import { RemoteCarets, type SampleCaret } from "@denrei/editor/test/remote-carets"
import { SplitView } from "@denrei/kit/components/app/responsive"
import { fn } from "storybook/test"
import { ProjectHeader } from "@/features/projects"
import { PanelFrame, screen } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { FavoriteButton } from "./FavoriteButton"
import { PageAside } from "./PageAside"
import { PageDocument } from "./PageDocument"
import { PageMenu } from "./PageMenu"
import { PagePresence } from "./PagePresence"
import { PageSyncNotice, type PageSyncState } from "./PageSyncNotice"
import { sampleAuthor, samplePageDetail, samplePresence } from "./pages-sample"

const page = samplePageDetail({
    body: `## Before the freeze

Ask the team to merge what is ready by Thursday. Anything that misses the cut waits for the next release.

- Freeze the release branch
- Run the full regression suite on staging
- Send the release notes to support

## After the release

Watch the error rate for an hour, then write a short summary of what went well.`,
})

const CARETS: SampleCaret[] = [
    { person: { name: "Ben Ito", hue: "orange" }, at: "misses the cut" },
    { person: { name: "Omar Haddad", hue: "red" }, at: "regression suite", selects: "Run the full" },
]

const noop = fn()

const pageCommands = {
    title: page.title,
    isTrashed: false,
    isFullWidth: false,
    rename: noop,
    newSubpage: noop,
    duplicate: noop,
    openPicker: noop,
    copyLink: noop,
    toggleFullWidth: noop,
    trash: noop,
}

// shortcut: PageScreen loads its own data, so this screen is composed from its parts until the server feeds presence.
function CoEditingPage({ notice }: { notice?: PageSyncState }) {
    return (
        <>
            <ProjectHeader
                workspace="acme"
                crumbs={[{ label: page.title }]}
                phoneTitle="Pages"
                wideActions={<FavoriteButton isFavorite={false} onToggle={noop} />}
                actions={
                    <>
                        <PagePresence people={samplePresence} />
                        <PageMenu workspace="acme" commands={pageCommands} />
                    </>
                }
            />
            <SplitView
                asideLabel="Properties"
                storageKey="denrei.story.page.properties"
                main={
                    <>
                        {notice && (
                            <div className="doc-column -mb-8 pt-8">
                                <PageSyncNotice state={notice} onCopyMine={noop} />
                            </div>
                        )}
                        <RemoteCarets carets={CARETS}>
                            <PageDocument
                                page={page}
                                references={[]}
                                upload={() => Promise.resolve({ file_id: "f1" })}
                                resolveFile={() => Promise.resolve(undefined)}
                                onChange={noop}
                                onReload={noop}
                                onCopyMine={noop}
                            />
                        </RemoteCarets>
                    </>
                }
                aside={<PageAside page={page} author={sampleAuthor} workspace="acme" />}
            />
        </>
    )
}

const meta = preview.meta({
    title: "Pages/Pages/Page co-editing",
    parameters: screen,
    decorators: [
        (Story) => (
            <PanelFrame>
                <Story />
            </PanelFrame>
        ),
    ],
})

export const Default = meta.story({ render: () => <CoEditingPage /> })

export const Connecting = meta.story({ render: () => <CoEditingPage notice="connecting" /> })

export const Reconnecting = meta.story({ render: () => <CoEditingPage notice="reconnecting" /> })

export const TooLong = meta.story({ name: "Too long", render: () => <CoEditingPage notice="too_long" /> })

export const NoAccess = meta.story({ name: "No access", render: () => <CoEditingPage notice="no_access" /> })
