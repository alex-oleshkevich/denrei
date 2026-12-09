import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { FavoriteButton } from "./FavoriteButton"

const meta = preview.meta({
    title: "Blocks/Pages/FavoriteButton",
    component: FavoriteButton,
    args: { isFavorite: false, onToggle: fn() },
})

export const NotFavorite = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const button = canvas.getByRole("button", { name: "Add to favorites" })
        await expect(button).toHaveAttribute("aria-pressed", "false")
        await userEvent.click(button)
        await expect(args.onToggle).toHaveBeenCalled()
    },
})

export const Favorite = meta.story({
    args: { isFavorite: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Remove from favorites" })).toHaveAttribute(
            "aria-pressed",
            "true",
        )
    },
})
