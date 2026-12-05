import preview from "../../../.storybook/preview"
import { Button } from "./button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "./card"

const meta = preview.meta({ component: Card, title: "Primitives/Card", tags: ["autodocs"] })

export const Default = meta.story({
    render: () => (
        <Card className="max-w-md">
            <CardHeader>
                <CardTitle>Workspace</CardTitle>
                <CardDescription>The name and URL your team sees.</CardDescription>
            </CardHeader>
            <CardContent>
                <p>Acme Inc · denrei.dev/acme</p>
            </CardContent>
            <CardFooter>
                <Button>Save</Button>
                <Button variant="ghost">Cancel</Button>
            </CardFooter>
        </Card>
    ),
})

export const LongContent = meta.story({
    render: () => (
        <Card className="max-w-md">
            <CardHeader>
                <CardTitle>A very long card title that wraps onto a second line when the panel is narrow</CardTitle>
                <CardDescription>
                    Descriptions wrap too: this one explains in detail what the settings below change, who sees the
                    change, and when it takes effect for the members of the workspace.
                </CardDescription>
            </CardHeader>
        </Card>
    ),
})
