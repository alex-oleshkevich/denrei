import { buttonVariants } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { ArrowUpRight } from "lucide-react"

export type ReleaseLinkProps = { workspace: string; projectKey: string; release_id: string }

export function ReleaseLink({ workspace, projectKey, release_id }: ReleaseLinkProps) {
    return (
        <Link
            to="/$workspace/projects/$key/releases/$release_id"
            params={{ workspace, key: projectKey, release_id }}
            aria-label="Open release"
            title="Open release"
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        >
            <ArrowUpRight />
        </Link>
    )
}
