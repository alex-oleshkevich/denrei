import { fn } from "storybook/test"
import { Route as ProjectSectionRoute } from "@/routes/$workspace/projects.$key.$section"
import {
    sampleApps,
    sampleEpics,
    sampleIssue,
    sampleIssues,
    sampleLabels,
    sampleMembers,
    sampleReleaseViews,
    sampleStatuses,
    sampleUser,
} from "@/test/sample-data"
import { AppAt, screen as screenParameters } from "@/test/screen-story"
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
        releases: sampleReleaseViews,
        apps: sampleApps,
        statuses: sampleStatuses,
        people,
        assignable: people,
        agents: people,
        labels: sampleLabels,
        onChange: fn(),
        onClose: fn(),
    },
})

export const StatusPickerOpen = meta.story({})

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
})
