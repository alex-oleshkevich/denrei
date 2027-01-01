import { Checkbox } from "@denrei/kit/components/app/settings/controls"
import { SettingsBox, SettingsGroup, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { FieldError } from "@denrei/kit/components/ui/field"
import { Switch } from "@denrei/kit/components/ui/switch"
import { memo } from "react"
import { ALL_EVENTS, WEBHOOK_EVENT_GROUPS } from "./webhooks-data"

export type WebhookEventsFieldProps = {
    value: readonly string[]
    onChange: (events: string[]) => void
    error?: string
}

/** One switch for all events, or every event as a checkbox, one settings group per event group. */
export const WebhookEventsField = memo(function WebhookEventsField({
    value,
    onChange,
    error,
}: WebhookEventsFieldProps) {
    const hasAllEvents = value.includes(ALL_EVENTS)
    const toggle = (name: string, isChecked: boolean) =>
        onChange(isChecked ? [...value, name] : value.filter((current) => current !== name))

    const note = error ? (
        <FieldError>{error}</FieldError>
    ) : (
        value.length === 0 && <p className="text-fg-tertiary text-meta">Choose at least one event.</p>
    )

    return (
        <>
            {note && <div className="mt-8 px-4 max-md:px-0">{note}</div>}
            <div className={note ? "mt-3" : "mt-8"}>
                <SettingsBox>
                    <SettingsRow
                        title="All events"
                        description="Also events that Denrei adds later."
                        control={
                            <Switch
                                checked={hasAllEvents}
                                onCheckedChange={(isOn) => onChange(isOn ? [ALL_EVENTS] : [])}
                                aria-label="All events"
                            />
                        }
                    />
                </SettingsBox>
            </div>
            <div className="mt-8">
                {(hasAllEvents ? [] : WEBHOOK_EVENT_GROUPS).map((eventGroup) => {
                    const names = eventGroup.events.map((event) => event.name)
                    const hasAll = names.every((name) => value.includes(name))
                    const rest = value.filter((name) => !names.includes(name))
                    const what = eventGroup.allLabel.toLowerCase()

                    return (
                        <SettingsGroup
                            key={eventGroup.label}
                            title={eventGroup.label}
                            actions={
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={hasAll ? `Clear ${what}` : `Select ${what}`}
                                    onClick={() => onChange(hasAll ? rest : [...rest, ...names])}
                                >
                                    {hasAll ? "Clear" : "Select all"}
                                </Button>
                            }
                        >
                            <SettingsBox className="px-4 py-2">
                                <ul className="grid @md/card:grid-cols-2 gap-x-4">
                                    {eventGroup.events.map((event) => (
                                        <li key={event.name}>
                                            {/* biome-ignore lint/a11y/noLabelWithoutControl: Base UI renders the control inside the label */}
                                            <label className="press-row flex min-h-item items-center gap-2 py-1 text-fg-primary text-ui max-md:text-row">
                                                <Checkbox
                                                    label={event.label}
                                                    checked={value.includes(event.name)}
                                                    onChange={(isChecked) => toggle(event.name, isChecked)}
                                                />
                                                <span className="wrap-anywhere min-w-0">{event.label}</span>
                                            </label>
                                        </li>
                                    ))}
                                </ul>
                            </SettingsBox>
                        </SettingsGroup>
                    )
                })}
            </div>
        </>
    )
})
