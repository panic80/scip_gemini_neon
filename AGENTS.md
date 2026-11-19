# Project Memory

## Canvas App

- **App Name:** `G4xG8 Unit Dashboard`
- **Studio URL:** `https://make.powerapps.com/e/Default-325b4494-1587-40d5-bb31-8b660b7f1038/canvas/?action=edit&app-id=%2Fproviders%2FMicrosoft.PowerApps%2Fapps%2F4039deec-1d77-4932-af5b-6d54a33ce7a4`
- **Environment ID:** `Default-325b4494-1587-40d5-bb31-8b660b7f1038`
- **Environment Name:** `ND-DN (default)`
- **App ID:** `4039deec-1d77-4932-af5b-6d54a33ce7a4`
- **Environment Category:** `prod`
- **Connection Method:** Connect via the Antigravity `browser` subagent directly to Power Apps Studio using the signed-in Chrome session (supports interactive Microsoft 365 / Authenticator MFA and tenant controls). Do **not** use `canvas-authoring` MCP `connect` or `pac auth create` from this unmanaged Mac — both are blocked by Entra ID `DeviceAuthTls` Conditional Access (and Device Code Flow is disabled by IT).
- **Session Handling:** Reuse the open Studio tab in Chrome rather than opening a conflicting second tab, keep the `browser` subagent idle (do not kill it), and reuse its `conversationId` via `send_message` for follow-up reads or edits during a session.
