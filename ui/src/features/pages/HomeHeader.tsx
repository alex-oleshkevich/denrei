import { ViewHeader } from "@denrei/kit/components/app/chrome"
import { Button } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { memo } from "react"

export type HomeHeaderProps = { home: string; workspace: string; projectKey?: string; onNewPage: () => void }

export const HomeHeader = memo(function HomeHeader({ home, workspace, projectKey, onNewPage }: HomeHeaderProps) {
    const allPages = projectKey ? (
        <Link to="/$workspace/projects/$key/pages/all" params={{ workspace, key: projectKey }} />
    ) : (
        <Link to="/$workspace/wiki/all" params={{ workspace }} />
    )
    return (
        <ViewHeader
            title={`${home} / Pages`}
            actions={
                <>
                    <Button variant="ghost" render={allPages}>
                        All pages
                    </Button>
                    <Button onClick={onNewPage}>
                        <Plus /> New page
                    </Button>
                </>
            }
        />
    )
})
