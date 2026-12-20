import type { ReactNode } from "react"
import { SettingsBox, SettingsGroup, SettingsRow } from "./settings/layout"

export type ConnectionGroupProps = {
    accounts: readonly { account_id: string; name: string; status: ReactNode; action?: ReactNode }[]
    fallback?: ReactNode
}

export function ConnectionGroup({ accounts, fallback }: ConnectionGroupProps) {
    return (
        <SettingsGroup title="Connection">
            <SettingsBox>
                {accounts.length === 0
                    ? fallback
                    : accounts.map(({ account_id, name, status, action }) => (
                          <SettingsRow
                              key={account_id}
                              title={name}
                              columns={!action}
                              control={
                                  <>
                                      {status}
                                      {action}
                                  </>
                              }
                          />
                      ))}
            </SettingsBox>
        </SettingsGroup>
    )
}
