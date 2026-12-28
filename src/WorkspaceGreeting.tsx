import { useEffect, useState } from 'react'
import { authClient } from './auth/client'
import { requestAccountProfile } from './profile/common-profile'
import { type Language } from './i18n'
import { workspaceCopy } from './workspace-copy'

/** Presentation only: names come from the signed-in identity's central profile. */
export function WorkspaceGreeting({ userId, language }: Readonly<{ userId: string | null; language: Language }>) {
  const [profile, setProfile] = useState<{ owner: string; name: string } | null>(null)
  useEffect(() => {
    if (!userId || !authClient) return
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)
    void requestAccountProfile(() => authClient!.auth.getSession(), userId, controller.signal)
      .then(result => {
        if (!controller.signal.aborted && result.customer.orbisIdentityId === userId) {
          setProfile({ owner: userId, name: result.profile.name.trim() })
        }
      }).catch(() => { /* A missing name must never block module navigation. */ })
      .finally(() => clearTimeout(timeout))
    return () => { controller.abort(); clearTimeout(timeout) }
  }, [userId])
  const name = profile?.owner === userId ? profile.name : ''
  const copy = workspaceCopy(language)
  return <p className="r8-identity-name"><small>{userId ? copy.hello : copy.guest}{name ? ',' : ''}</small>{name && <strong className="workspace-name">{name}</strong>}</p>
}
