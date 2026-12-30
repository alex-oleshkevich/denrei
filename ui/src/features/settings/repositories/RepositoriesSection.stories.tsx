import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { RepositoriesSection } from "./RepositoriesSection"

const LONG_PATH = "acme/a-very-long-repository-name-that-does-not-fit-in-one-row-of-the-settings-page"

const linked = [
    { repository_id: "1", path: "acme/api" },
    { repository_id: "2", path: "acme/web" },
]

const available = [
    { code_host_id: "h", host_repository_id: 3, path: "acme/mobile", project_id: null },
    { code_host_id: "h", host_repository_id: 4, path: "acme/payments", project_id: "pay" },
    { code_host_id: "h", host_repository_id: 5, path: LONG_PATH, project_id: null },
]

const meta = preview.meta({
    title: "Blocks/Settings/Repositories",
    component: RepositoriesSection,
    parameters: { layout: "padded" },
    args: {
        project_id: "api",
        repositories: linked,
        projects: [{ project_id: "pay", key: "PAY" }],
        canManage: true,
        isConnected: true,
        // biome-ignore lint/a11y/useAnchorContent: the row renders the link's text
        settingsLink: <a href="/acme/settings/integrations/github" />,
        available,
        onRetry: fn(),
        onPickingChange: fn(),
        onAdd: fn(),
        onRemove: fn(),
    },
    decorators: [
        (Story) => (
            <div className="max-w-2xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story()

export const NoneLinked = meta.story({ args: { repositories: [] } })

export const NoneLinkedForAMember = meta.story({ args: { repositories: [], canManage: false } })

export const RowsForAMember = meta.story({ args: { canManage: false } })

export const GithubNotConnected = meta.story({ args: { repositories: [], isConnected: false } })

export const VeryLongName = meta.story({ args: { repositories: [{ repository_id: "1", path: LONG_PATH }] } })

export const RepositoryOfAnotherProject = meta.story({ args: { picking: "add" } })

export const LoadingTheList = meta.story({ args: { picking: "add", available: undefined } })

export const GithubDoesNotAnswer = meta.story({
    args: { picking: "add", available: undefined, hasLoadError: true },
})

export const NothingFound = meta.story({ args: { picking: "add", available: [] } })

export const Removing = meta.story({ args: { picking: "remove" } })
