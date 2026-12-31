import type { RoundQuestion } from "./round-data"

export const sampleRound: RoundQuestion[] = [
    {
        plan_item_id: "ask-keep",
        question: "How long do we keep an action that was not sent?",
        options: [
            { label: "Until it is sent", hint: "Nothing is lost, and an old action can surprise the depot." },
            { label: "One day", hint: "The courier hears about an action that expired." },
            { label: "One shift" },
        ],
        recommended: 0,
        answer: null,
    },
    {
        plan_item_id: "ask-conflict",
        question: "Who wins when the depot and the courier change the same delivery?",
        options: [
            { label: "The courier", hint: "They stand at the door." },
            { label: "The depot" },
            { label: "Ask the courier" },
        ],
        recommended: 0,
        answer: null,
    },
    {
        plan_item_id: "ask-photos",
        question: "Do photos go over mobile data?",
        options: [{ label: "Yes" }, { label: "Only on Wi-Fi", hint: "The proof of delivery arrives in the evening." }],
        recommended: 1,
        answer: null,
    },
]

export const longQuestion: RoundQuestion = {
    plan_item_id: "ask-long",
    question:
        "The depot plans the next day at six in the evening, and some couriers come back online only after that. What should the plan show for a delivery whose result is still on a phone, and who has to look at it again when the result arrives in the middle of the planning?",
    options: [
        {
            label: "Show it as not known yet, and let the dispatcher decide before the planning ends",
            hint: "The dispatcher sees every open delivery in one list, and has to go through it by hand each evening.",
        },
        {
            label: "Plan it again as if nobody had been there",
            hint: "No work in the evening, but a courier can drive to an address where the parcel was left a day before.",
        },
        { label: "Leave it out until the result is there" },
        { label: "https://depot.example.com/rules/deliveries-without-a-result-at-the-end-of-the-day" },
    ],
    recommended: 0,
    answer: null,
}
