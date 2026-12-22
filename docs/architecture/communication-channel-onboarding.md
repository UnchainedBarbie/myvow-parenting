# Communication channel onboarding and account settings

This specification adds communication-channel requirements to the Gmail pilot and launch-readiness plans. The personal Gmail pilot proceeds without waiting for complete new-user onboarding.

## Pilot now

Implement and use:

- Account-level communication connections
- Settings → Communication Channels
- Connected Gmail through OAuth
- Existing direct MyVow messaging
- Existing case ingest email through the current Postmark path
- Civil Communicator sender confirmation and setup status
- Neutral email notification preferences
- Visible synchronization failures

Do not present unavailable methods as working features.

## Communication setup during onboarding

Ask the parent how they currently communicate with their co-parent:

- Ordinary email
- Court-ordered communication platform, such as Civil Communicator
- Direct MyVow messaging
- Skip communication setup for now

Only one parent is required to use MyVow.

Communication setup is optional. Calendars, expenses, documents, Sage, and other parenting administration remain available if setup is skipped.

This onboarding question is a launch-readiness task. The pilot uses Settings → Communication Channels.

## Email identity options

### Connected Gmail

- Connect a parent-owned Gmail account through OAuth.
- Recommend a dedicated parenting email rather than a mixed personal inbox.
- Allow the parent to create a separate Gmail account if needed.
- Preserve independent access to the mailbox.
- Explain requested permissions and email-processing consent.

### MyVow-provided email

- Automatically assign a unique communication address.
- Support receiving and sending external communications.
- Preserve original emails and attachments.
- Customer-facing domain naming remains undecided.

The current case ingest address remains the existing Postmark path. It is not the finished MyVow-provided email product. Do not offer MyVow-provided email as a working setup choice until domain, provisioning, and send/receive verification are complete.

## Communication Channels settings

Permanent Settings section: Communication Channels.

Display:

- Active communication method
- Connected email address
- Connection and synchronization status
- Last successful synchronization
- Configured co-parent email addresses
- External communication platform, if applicable
- Reconnect, disconnect, and change-channel actions
- Notification preferences
- Historical communication import options, when supported

Keep communication email addresses separate from login and notification email addresses.

## External communication platforms

Civil Communicator is the first supported external platform.

- Provide platform-specific setup instructions.
- Explain that Civil Communicator remains the required communication and review platform.
- Verify inbound and outbound functionality before indicating that setup is complete.
- Preserve platform-specific submission and review statuses.
- Support changing platforms without losing historical records.

Pilot completion rule: Civil Communicator selected, confirmed Civil Communicator sender, connected Gmail, registered communication email matching that Gmail address, and a successful synchronization.

See `docs/architecture/civil-communicator-pilot.md` for the capabilities published by Civil Communicator and the unpublished gaps.

## Notifications

Parents can configure notices for:

- New incoming communications
- Rejected communications or communications requiring revision
- Parenting matters requiring attention
- Appointment reminders
- Outstanding-item summaries
- Connection failures and expired authorization

Default to neutral notifications without sensitive message content.

Email notifications come first. Native iOS and Android push notifications are launch-readiness work.

Deep-link incoming email notices to Messages. Later notices should deep-link to the relevant Sage conversation or task.

## My Vow onboarding

Incorporate personal vow creation into onboarding. Sage should help the parent establish parenting commitments and explain how those commitments guide future interactions.

Keep personal vows separate from official communications and court evidence.

This is a launch-readiness task. Do not delay the Gmail pilot to build it.

## Architecture

- Communication connections belong to the user's MyVow account, not a particular device.
- Support web, iOS, and Android through shared backend services.
- Preserve historical evidence when users change or disconnect communication channels, subject to applicable retention policies.
- Keep provider-specific integration logic separate from Sage, evidence storage, and reporting.
- Preserve explicit parent approval before sending communications.
- Prevent duplicate imports and submissions when changing channels.
- Make synchronization failures visible rather than silently missing communications.
- Maintain case isolation and parent-specific permissions.

## Launch-readiness tasks

Do not delay the personal Gmail pilot for these items:

- Google production verification and applicable security assessment
- MyVow-provided communication email configuration
- Automatic email address provisioning
- Historical import controls
- Complete new-user onboarding, including communication setup and personal vows
- Native mobile OAuth configuration and push notifications
