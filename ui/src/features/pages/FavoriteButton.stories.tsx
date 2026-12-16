import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { FavoriteButton } from "./FavoriteButton"

const meta = preview.meta({
    title: "Blocks/Pages/FavoriteButton",
    component: FavoriteButton,
    args: { isFavorite: false, onToggle: fn() },
})

export const NotFavorite = meta.story({})

export const Favorite = meta.story({
    args: { isFavorite: true },
})
