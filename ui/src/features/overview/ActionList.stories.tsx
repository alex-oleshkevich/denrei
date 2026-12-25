import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ActionList } from "./overview-blocks"
import { sampleOverview } from "./overview-sample"

const { actions, projects } = sampleOverview().facts
const [blocker, question] = actions

const meta = preview.meta({
    title: "Blocks/Overview/Actions",
    component: ActionList,
    args: {
        actions,
        results: {},
        projectNames: Object.fromEntries(projects.map(({ key, name }) => [key, name])),
        isExpanded: false,
        onToggleExpanded: fn(),
        onResult: fn(),
        onWriteAnswer: fn(),
        onOpenPullRequest: fn(),
    },
})

export const Default = meta.story({})

export const Expanded = meta.story({ args: { isExpanded: true } })

export const QuestionOpen = meta.story({ args: { writingFor: "guest-card" } })

export const Answered = meta.story({ args: { results: { "guest-card": "You answered: No, members only" } } })

export const ApprovedWithUndo = meta.story({ args: { results: { "approve-app": "Approved" } } })

export const Blocker = meta.story({ args: { actions: blocker ? [blocker] : [], projectNames: undefined } })

export const LongText = meta.story({
    args: {
        actions: question
            ? [
                  {
                      ...question,
                      title: "Should guests who check out without an account be able to save their card for next time, so that a returning guest does not type the number again, even though the card then stays on file without a password?",
                      choices: [
                          "Yes, keep it for a year",
                          "No, members only",
                          "Ask the guest every time",
                          "You decide",
                      ],
                  },
              ]
            : [],
    },
})

export const AlsoWaiting = meta.story({ args: { heading: "Also waiting for you", actions: actions.slice(0, 1) } })

export const Dark = meta.story({ globals: { theme: "dark" } })
