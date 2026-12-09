import { Button } from "@denrei/kit/components/ui/button"
import { Star } from "lucide-react"

export type FavoriteButtonProps = { isFavorite: boolean; onToggle: () => void }

export function FavoriteButton({ isFavorite, onToggle }: FavoriteButtonProps) {
    return (
        <Button
            variant="ghost"
            size="icon-sm"
            aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
            aria-pressed={isFavorite}
            onClick={onToggle}
        >
            <Star className={isFavorite ? "fill-current text-warning" : undefined} />
        </Button>
    )
}
