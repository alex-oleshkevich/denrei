import { fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { ProviderDialog, SecretDialog } from "./secret-dialogs"
import { exactSecret, onePassword, options, patternSecret, previewSecret, projectSecret, vault } from "./secrets-sample"

const dialogArgs = { onClose: fn(), onSave: fn() }

/** Add or edit a project secret, and add or edit a workspace secret provider. */
const meta = preview.meta({
    title: "Blocks/Settings/Secret dialogs",
    component: SecretDialog,
    args: { ...dialogArgs, options },
})
export const AddSecret = meta.story({})
export const EditBuiltIn = meta.story({ args: { secret: exactSecret } })
export const EditReference = meta.story({ args: { secret: projectSecret } })
export const Pattern = meta.story({ args: { secret: patternSecret } })
export const AllPreviews = meta.story({ args: { secret: previewSecret } })
export const AddProvider = meta.story({ render: () => <ProviderDialog {...dialogArgs} /> })
export const EditVault = meta.story({ render: () => <ProviderDialog {...dialogArgs} provider={vault} /> })
export const EditOnePassword = meta.story({ render: () => <ProviderDialog {...dialogArgs} provider={onePassword} /> })
export const Mobile = meta.story({
    args: { secret: previewSecret },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
export const Dark = meta.story({ args: { secret: patternSecret }, globals: { theme: "dark" } })
