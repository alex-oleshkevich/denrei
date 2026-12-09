import preview from "../../../.storybook/preview"
import { PageIcon } from "./PageIcon"

const meta = preview.meta({ title: "Blocks/Pages/PageIcon", component: PageIcon })

export const Emoji = meta.story({ args: { icon: "📦" } })

export const Fallback = meta.story({ args: { icon: null } })
