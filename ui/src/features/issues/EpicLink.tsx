import { buttonVariants } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { ArrowUpRight } from "lucide-react"

export type EpicLinkProps = { workspace: string; projectKey: string; epic_id: string }

export function EpicLink({ workspace, projectKey, epic_id }: EpicLinkProps) {
    return (
        <Link
            to="/$workspace/projects/$key/epics/$epic_id"
            params={{ workspace, key: projectKey, epic_id }}
            aria-label="Open epic"
            title="Open epic"
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
        >
            <ArrowUpRight />
        </Link>
    )
}
