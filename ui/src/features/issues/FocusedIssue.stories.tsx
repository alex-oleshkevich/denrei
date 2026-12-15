import { expect, fn, screen } from "storybook/test"
import { Route as ProjectSectionRoute } from "@/routes/$workspace/projects.$key.$section"
import {
    sampleEpics,
    sampleIssue,
    sampleIssues,
    sampleLabels,
    sampleMembers,
    sampleStatuses,
    sampleUser,
} from "@/test/sample-data"
import { AppAt, screen as screenParameters, settled } from "@/test/screen-story"
import preview from "../../../.storybook/preview"
import { FOCUSED_ISSUE_PICKERS, FocusedIssueCommands, KeyboardPicker } from "./FocusedIssue"
import { issueCommandContext } from "./issue-command-context"
import { issueKey } from "./issue-format"

const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))

const focusedIssue = issueCommandContext({
    issue: sampleIssue,
    key: issueKey({ key: "MOB" }, sampleIssue),
    pickers: FOCUSED_ISSUE_PICKERS,
    openPicker: fn(),
})

const meta = preview.meta({
    title: "Blocks/Issues/Focused issue",
    component: KeyboardPicker,
    args: {
        workspace: "acme",
        projectKey: "MOB",
        issue: sampleIssue,
        kind: "status",
        issues: sampleIssues,
        epics: sampleEpics,
        statuses: sampleStatuses,
        people,
        assignable: people,
        agents: people,
        labels: sampleLabels,
        onChange: fn(),
        onClose: fn(),
    },
})

export const StatusPickerOpen = meta.story({
    play: async () => {
        for (const status of sampleStatuses)
            await expect(await screen.findByRole("option", { name: new RegExp(`^${status.name}`) })).toBeVisible()
    },
})

export const CommandMenuListsFocusedIssue = meta.story({
    parameters: screenParameters,
    render: () => (
        <>
            <FocusedIssueCommands context={focusedIssue} />
            <AppAt
                to={ProjectSectionRoute.to}
                params={{ workspace: "acme", key: "MOB", section: "issues" }}
                user={sampleUser}
            />
        </>
    ),
    play: async (context) => {
        await settled(context)
        await context.userEvent.keyboard("{Control>}k{/Control}")
        for (const title of ["Change status…", "Change priority…", "Change assignee…"])
            await expect(await screen.findByRole("option", { name: new RegExp(`^${title}`) })).toBeVisible()
    },
})
