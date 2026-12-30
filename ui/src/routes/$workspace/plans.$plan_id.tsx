import { createFileRoute } from "@tanstack/react-router"
import { PlanPage, type PlanSearch, parsePlanSearch } from "@/features/plans"

export const Route = createFileRoute("/$workspace/plans/$plan_id")({
    staticData: { title: "Plan", scrollsInside: true, hidesBottomNav: true },
    validateSearch: parsePlanSearch,
    component: PlanRoute,
})

function PlanRoute() {
    const { workspace, plan_id } = Route.useParams()
    const { tab, page, zen, chat } = Route.useSearch()
    const navigate = Route.useNavigate()
    const changeSearch = (change: PlanSearch) =>
        navigate({ to: ".", search: (search) => parsePlanSearch({ ...search, ...change }), replace: true })

    return (
        <PlanPage
            workspace={workspace}
            planId={plan_id}
            tab={tab ?? "board"}
            onTabChange={(next) => changeSearch({ tab: next })}
            page={page}
            onPageChange={(next) => changeSearch({ page: next })}
            isZen={zen === true}
            onZenChange={(isZen) => changeSearch({ zen: isZen || undefined })}
            opensChat={chat === true}
            onChatOpened={() => changeSearch({ chat: undefined })}
        />
    )
}
