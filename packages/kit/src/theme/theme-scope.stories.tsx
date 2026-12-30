import preview from "../../.storybook/preview"
import { Button } from "../components/ui/button"
import { ThemeScope } from "./theme-scope"

const meta = preview.meta({
    component: ThemeScope,
    title: "Components/Theme scope",
    tags: ["autodocs"],
    args: {
        mode: "dark",
        className: "flex max-w-sm flex-col items-start gap-3 rounded-lg border border-line-primary p-4",
        children: (
            <>
                <p>This box keeps its own theme.</p>
                <p className="text-fg-tertiary">Change the theme of the page to see it.</p>
                <Button variant="outline">Save</Button>
            </>
        ),
    },
})

export const Dark = meta.story({})

export const Light = meta.story({ args: { mode: "light" } })
