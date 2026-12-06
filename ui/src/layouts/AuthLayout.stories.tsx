import { Button } from "@denrei/kit/components/ui/button"
import { Input } from "@denrei/kit/components/ui/input"
import preview from "../../.storybook/preview"
import { AuthLayout } from "./AuthLayout"

const meta = preview.meta({
    title: "Blocks/Shell/Auth",
    component: AuthLayout,
    args: {
        title: "Welcome to Denrei",
        description: "Sign in to continue.",
        children: (
            <>
                <Input aria-label="Email" placeholder="you@studio.io" />
                <Button>Continue</Button>
            </>
        ),
    },
})

export const Default = meta.story()

export const WithFooter = meta.story({ args: { footer: "By continuing you agree to the terms." } })

export const Dark = meta.story({ globals: { theme: "dark" } })

export const LongTitle = meta.story({
    args: {
        title: "A title that is much longer than the card is wide, so it has to wrap onto several lines",
        description: undefined,
    },
})
