import { CollapsibleLabel } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { Star } from "lucide-react"

export type FavoriteButtonProps = { isFavorite: boolean; onToggle: () => void }

export function FavoriteButton({ isFavorite, onToggle }: FavoriteButtonProps) {
    return (
        <Button variant="ghost" aria-pressed={isFavorite} onClick={onToggle}>
            <Star className={isFavorite ? "fill-current text-hue-amber-solid" : undefined} />
            <CollapsibleLabel>Favorite</CollapsibleLabel>
        </Button>
    )
}
