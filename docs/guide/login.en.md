# Sign in and choose a project

[Workbench guide](../plugin.en.md) · [简体中文](login.md)

Need a key? With the workbench in English, select **Get a key** on the sign-in page to open the [Agnes platform](https://platform.agnes-ai.com/) in a new tab. Register, then open **Developer Services** to get a post-training key. Return to the workbench to sign in.

1. Open **Post-training workbench**. Select **China** (Nanjing) or **International** (Singapore) next to **Access Token** or **Recent accounts**. The default is China on first use, then the last successful sign-in route. Changing routes keeps the token and label you entered. Changing languages keeps the selected route. Enter your platform token on the sign-in page. Keep secrets out of the optional local label, which allows up to 24 characters.
2. Select **Sign in to workbench**. Choose the project in the header. Check invitations and membership under **Project management** if the project is missing.
3. Save unfinished forms before switching. Select **Switch account** and choose a saved account or **Use another account**. Enter the token again for accounts marked **Verify**. If verification fails, the current account stays active.

Sign-in verification, workbench API calls and MCP use the selected route. Both routes share your account history, projects, tasks and data. After signing in, open **Switch account**, select a route and choose **Confirm route change**. The workbench verifies your current token and keeps the original route if verification fails. The pulsing dot indicates the selected route, not network health.

## Shared devices

The workbench and conversations share the active platform identity within an AGH profile. Switching accounts invalidates pending approvals. Submitted jobs continue in the cloud. Return to the original account and project to check a request.

Opt in to quick switching to keep temporary credentials for this service run. Signing out or restarting the service clears tokens from memory. Closing the page keeps the session active.

The plugin remembers the last 10 accounts. After signing out, remove entries under **Manage**. Chat history and workspace files remain accessible. Use separate AGH profiles and working directories on shared devices.
