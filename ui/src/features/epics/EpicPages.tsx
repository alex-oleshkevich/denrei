import { PropGroup, PropRow } from "@denrei/kit/components/app/properties"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { Link } from "@tanstack/react-router"
import { Plus, X } from "lucide-react"
import { memo } from "react"
import { PagePicker, useEpicPages } from "@/features/pages"
import { pageLink } from "@/lib/page-path"

const reportFailure = (failure: unknown) =>
    toast.add({ title: failure instanceof Error ? failure.message : "Could not save the change", type: "error" })

export type EpicPagesProps = {
    workspace: string
    projectId: string
    epicId: string
    open?: boolean
    onOpenChange?: (open: boolean) => void
}

export const EpicPages = memo(function EpicPages({ workspace, projectId, epicId, open, onOpenChange }: EpicPagesProps) {
    const { pages, attach, detach } = useEpicPages(workspace, projectId, epicId)

    return (
        <PropGroup
            title="Pages"
            action={
                <PagePicker
                    workspace={workspace}
                    align="end"
                    open={open}
                    onOpenChange={onOpenChange}
                    onSelect={(page) => attach(page.page_id).catch(reportFailure)}
                >
                    <Button variant="ghost" size="icon-sm" aria-label="Add page">
                        <Plus />
                    </Button>
                </PagePicker>
            }
        >
            {pages?.map((page) => {
                const title = page.title || "Untitled"
                return (
                    <div key={page.page_id} className="group/page flex items-center">
                        <PropRow
                            icon={page.icon ?? null}
                            className={page.deleted_at ? "text-fg-tertiary line-through" : undefined}
                            render={<Link {...pageLink(workspace, page)} />}
                        >
                            <span className="truncate">{title}</span>
                        </PropRow>
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Remove ${title}`}
                            className="opacity-0 focus-visible:opacity-100 group-hover/page:opacity-100 max-md:opacity-100"
                            onClick={() => detach(page.page_id).catch(reportFailure)}
                        >
                            <X />
                        </Button>
                    </div>
                )
            })}
        </PropGroup>
    )
})
