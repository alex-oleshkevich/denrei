import { createFileRoute } from "@tanstack/react-router"
import { parsePagesSearch } from "@/features/pages"

export const Route = createFileRoute("/$workspace/wiki/all")({
    validateSearch: parsePagesSearch,
})
