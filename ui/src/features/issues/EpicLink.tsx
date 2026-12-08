import { Button } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { ArrowUpRight } from "lucide-react"

export type EpicLinkProps = { workspace: string; projectKey: string; epic_id: string }

export function EpicLink({ workspace, projectKey, epic_id }: EpicLinkProps) {
    return (
        <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Open epic"
            title="Open epic"
            render={
                <Link to="/$workspace/projects/$key/epics/$epic_id" params={{ workspace, key: projectKey, epic_id }} />
            }
        >
            <ArrowUpRight />
        </Button>
    )
}
