import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Avatar, AvatarFallback } from "./avatar"

const meta = preview.meta({ component: Avatar, title: "Primitives/Avatar", tags: ["autodocs"] })

/** No image: the initials show. */
export const Initials = meta.story({
    render: () => (
        <Avatar aria-label="Alex Kim">
            <AvatarFallback>AK</AvatarFallback>
        </Avatar>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByText("AK")).toBeVisible()
    },
})

export const Sizes = meta.story({
    render: () => (
        <div className="flex items-center gap-2">
            {(["sm", "default", "lg"] as const).map((size) => (
                <Avatar key={size} size={size}>
                    <AvatarFallback>AK</AvatarFallback>
                </Avatar>
            ))}
        </div>
    ),
})
