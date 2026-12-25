import { useState } from "react"

const HOUR_MS = 3_600_000

export type OverviewProject = { key: string; name: string }

export type BriefingPart = string | { link: string }

export type Briefing = {
    written_at: string
    headlines: Record<string, string>
    paragraphs: { project_key: string; parts: BriefingPart[] }[]
}

type ActionBase = { action_id: string; project_key: string; title: string; note: string; goal_id?: string }

export type OverviewAction =
    | (ActionBase & { kind: "blocker"; button: string; href: string })
    | (ActionBase & { kind: "question"; choices: string[] })
    | (ActionBase & { kind: "approval"; pull_request?: number })

export type OverviewNotification = {
    notification_id: string
    project_key: string
    text: string
    at: string
    is_new: boolean
}

export type OverviewGoal = { goal_id: string; project_key: string; name: string; progress: number; state: string }

export type Overview = {
    projects: OverviewProject[]
    briefing?: Briefing
    actions: OverviewAction[]
    notifications: OverviewNotification[]
    goals: OverviewGoal[]
}

export type OverviewResult = { status: "loading" } | { status: "failed" } | { status: "ready"; overview: Overview }

export const ALL_PROJECTS = ""

export const WAITING = "Waiting for you"

const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR_MS).toISOString()

export function sampleOverview(): Overview {
    return {
        projects: [
            { key: "DEN", name: "Denrei" },
            { key: "SHOP", name: "Shop" },
            { key: "WEB", name: "Website" },
        ],
        briefing: {
            written_at: hoursAgo(2),
            headlines: {
                [ALL_PROJECTS]: "Two parts of Denrei are ready for you, and Apple approved Shop 3.2.",
                DEN: "Two parts of Denrei are ready for you, but a failed payment stops all testing.",
                SHOP: "Apple approved version 3.2. One question holds up guest checkout.",
                WEB: "Website 2.0 is live, and nothing waits for you.",
            },
            paragraphs: [
                {
                    project_key: "DEN",
                    parts: [
                        "The ",
                        { link: "installable app" },
                        " and the ",
                        { link: "assistant chat" },
                        " are finished and tested, so they wait only for you. The ",
                        { link: "phone version" },
                        " is still being worked on tonight. Agents that repair their own failed tests are being tried out.",
                    ],
                },
                {
                    project_key: "DEN",
                    parts: [
                        "One thing holds everything back: GitHub has stopped testing new work because a payment failed.",
                    ],
                },
                {
                    project_key: "SHOP",
                    parts: [
                        "Apple approved ",
                        { link: "version 3.2" },
                        ", so Shop can ship on January 8 as planned. Guest checkout has stopped until you answer one question.",
                    ],
                },
                {
                    project_key: "WEB",
                    parts: [{ link: "Version 2.0" }, " went live yesterday. Nothing else is planned yet."],
                },
            ],
        },
        actions: [
            {
                action_id: "pay-github",
                kind: "blocker",
                project_key: "DEN",
                title: "Pay the GitHub bill",
                note: "No new work can be tested until then",
                button: "Open billing",
                href: "https://github.com/settings/billing",
            },
            {
                action_id: "guest-card",
                kind: "question",
                project_key: "SHOP",
                title: "Should guests be able to save their card for next time?",
                note: "Claude asks",
                choices: ["Yes", "No, members only", "You decide"],
                goal_id: "guest-checkout",
            },
            {
                action_id: "tested-by-hand",
                kind: "question",
                project_key: "DEN",
                title: "Part of the scheduled agents was tested by hand, not by automatic tests. Is that enough?",
                note: "An agent asks",
                choices: ["Yes, accept it", "No, add tests"],
                goal_id: "scheduled-agents",
            },
            {
                action_id: "approve-app",
                kind: "approval",
                project_key: "DEN",
                title: "Installable app",
                note: "Finished",
                pull_request: 91,
                goal_id: "installable-app",
            },
            {
                action_id: "approve-chat",
                kind: "approval",
                project_key: "DEN",
                title: "Assistant chat",
                note: "Finished",
                pull_request: 87,
                goal_id: "assistant-chat",
            },
            {
                action_id: "approve-tools",
                kind: "approval",
                project_key: "DEN",
                title: "Agents connected to outside tools",
                note: "Finished",
            },
            {
                action_id: "approve-pictures",
                kind: "approval",
                project_key: "DEN",
                title: "Agents must show pictures of visual changes",
                note: "Two new rules",
            },
        ],
        notifications: [
            {
                notification_id: "n1",
                project_key: "SHOP",
                text: "App Store approved version 3.2",
                at: hoursAgo(1),
                is_new: true,
            },
            {
                notification_id: "n2",
                project_key: "DEN",
                text: "Agents can now attach files to an issue",
                at: hoursAgo(6),
                is_new: true,
            },
            {
                notification_id: "n3",
                project_key: "DEN",
                text: "Issues close by themselves again when their work is merged",
                at: hoursAgo(13),
                is_new: true,
            },
            {
                notification_id: "n4",
                project_key: "WEB",
                text: "Website 2.0 went live",
                at: hoursAgo(20),
                is_new: false,
            },
            {
                notification_id: "n5",
                project_key: "DEN",
                text: "Releases and apps have their own screens",
                at: hoursAgo(26),
                is_new: false,
            },
            {
                notification_id: "n6",
                project_key: "SHOP",
                text: "Faster search is finished",
                at: hoursAgo(30),
                is_new: false,
            },
        ],
        goals: [
            { goal_id: "installable-app", project_key: "DEN", name: "Installable app", progress: 1, state: WAITING },
            { goal_id: "assistant-chat", project_key: "DEN", name: "Assistant chat", progress: 1, state: WAITING },
            {
                goal_id: "scheduled-agents",
                project_key: "DEN",
                name: "Scheduled agents",
                progress: 0.71,
                state: WAITING,
            },
            { goal_id: "phone-version", project_key: "DEN", name: "Phone version", progress: 0, state: "Being built" },
            { goal_id: "releases", project_key: "DEN", name: "Releases", progress: 0.87, state: "Almost done" },
            { goal_id: "github", project_key: "DEN", name: "GitHub connection", progress: 0.86, state: "Almost done" },
            { goal_id: "guest-checkout", project_key: "SHOP", name: "Guest checkout", progress: 0.6, state: WAITING },
            { goal_id: "shop-3-2", project_key: "SHOP", name: "Version 3.2", progress: 0.9, state: "Ships January 8" },
            { goal_id: "web-2-0", project_key: "WEB", name: "Version 2.0", progress: 1, state: "Released" },
        ],
    }
}

export function useOverview(): OverviewResult {
    const [overview] = useState(sampleOverview)
    return { status: "ready", overview }
}
