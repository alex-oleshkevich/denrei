import { HttpResponse, http } from "msw"
import type { RoundQuestion } from "@/features/plans/grill/round-data"

const ROUND_PATH = "/api/workspaces/:slug/plans/:plan_id/round"
const NO_CONTENT = 204
const NOT_FOUND = 404

export function mockPlanRound(initial: readonly RoundQuestion[] = []) {
    let questions = [...initial]

    return [
        http.get(ROUND_PATH, () => HttpResponse.json(questions)),
        http.post(ROUND_PATH, () => {
            questions = []
            return new HttpResponse(null, { status: NO_CONTENT })
        }),
        http.post(`${ROUND_PATH}/:plan_item_id`, async ({ params, request }) => {
            const { answer } = (await request.json()) as { answer: string }
            if (!questions.some(({ plan_item_id }) => plan_item_id === params.plan_item_id))
                return HttpResponse.json({ message: "Not found" }, { status: NOT_FOUND })
            questions = questions.map((question) =>
                question.plan_item_id === params.plan_item_id ? { ...question, answer } : question,
            )
            return HttpResponse.json(questions)
        }),
    ]
}
