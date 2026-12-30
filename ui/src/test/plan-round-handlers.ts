import { HttpResponse, http } from "msw"
import type { RoundQuestion } from "@/features/plans/grill/round-data"

const ROUND_PATH = "/api/workspaces/:slug/plans/:plan_id/round"
const NO_CONTENT = 204
const CONFLICT = 409

const changed = () => HttpResponse.json({ message: "The questions changed. Look at them again." }, { status: CONFLICT })

export function mockPlanRound(initial: readonly RoundQuestion[] = []) {
    let questions = [...initial]

    return [
        http.get(ROUND_PATH, () => HttpResponse.json(questions)),
        http.post(ROUND_PATH, async ({ request }) => {
            const { questions: shown } = (await request.json()) as { questions: RoundQuestion[] }
            if (questions.length > 0 && JSON.stringify(shown) !== JSON.stringify(questions)) return changed()
            questions = []
            return new HttpResponse(null, { status: NO_CONTENT })
        }),
        http.post(`${ROUND_PATH}/:plan_item_id`, async ({ params, request }) => {
            const { answer, question } = (await request.json()) as { answer: string; question: string }
            const answered = questions.find(({ plan_item_id }) => plan_item_id === params.plan_item_id)
            if (answered?.question !== question) return changed()
            questions = questions.map((other) => (other === answered ? { ...other, answer } : other))
            return HttpResponse.json(questions)
        }),
    ]
}
