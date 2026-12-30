import { LoadedPropGroup, PropRow } from "@denrei/kit/components/app/properties"
import { Link } from "@tanstack/react-router"
import { CircleCheck, LayoutTemplate } from "lucide-react"
import { useIssueMockups } from "./mockup-queries"

/** A screen that an issue is built from. */
export type IssueMockup = { mockup_id: string; key: string; name: string; is_approved: boolean }

export type IssueMockupsProps = {
    workspace: string
    mockups: readonly IssueMockup[]
    isLoading: boolean
    hasError: boolean
    onRetry: () => void
}

export function IssueMockups({ workspace, mockups, ...group }: IssueMockupsProps) {
    return (
        <LoadedPropGroup title="Mockups" {...group}>
            {mockups.map(({ mockup_id, key, name, is_approved }) => (
                <PropRow
                    key={mockup_id}
                    icon={is_approved ? <CircleCheck className="text-hue-green-solid" /> : <LayoutTemplate />}
                    render={<Link to="/$workspace/mockups/$mockup_key" params={{ workspace, mockup_key: key }} />}
                >
                    <span className="text-fg-tertiary">{key}</span> {name}
                    {is_approved && <span className="sr-only">, approved</span>}
                </PropRow>
            ))}
        </LoadedPropGroup>
    )
}

export type IssueMockupsGroupProps = { workspace: string; issueKey: string; issueId: string; withLoading?: boolean }

export function IssueMockupsGroup({ workspace, issueKey, issueId, withLoading = true }: IssueMockupsGroupProps) {
    const { mockups, isLoading, error, retry } = useIssueMockups(workspace, issueKey, issueId)
    return (
        <IssueMockups
            workspace={workspace}
            mockups={mockups ?? []}
            isLoading={withLoading && isLoading}
            hasError={error !== undefined}
            onRetry={retry}
        />
    )
}
