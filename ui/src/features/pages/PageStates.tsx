import { NotFoundState } from "@denrei/kit/components/app/route-states"
import { Link } from "@tanstack/react-router"
import { DetailLoading } from "@/layouts/DetailLoading"
import { ShellHeader } from "@/layouts/PanelLayout"

export type PagesNotFoundProps = { workspace: string }

export function PagesNotFound({ workspace }: PagesNotFoundProps) {
    return (
        <>
            <ShellHeader crumbs={[{ label: "Page not found" }]} />
            <NotFoundState line="Page not found" home={<Link to="/$workspace/inbox" params={{ workspace }} />} />
        </>
    )
}

export function PagesLoading() {
    return <DetailLoading label="Loading page" />
}
