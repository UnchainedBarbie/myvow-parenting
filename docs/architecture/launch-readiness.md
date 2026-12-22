# Launch readiness

These items are documented for a later launch. They are not implemented in the current pilot unless already required for Gmail synchronization.

## Google OAuth and security

- Move the Google Cloud consent screen out of Testing after production verification.
- Testing-mode refresh tokens expire after 7 days. The parent must reconnect. MyVow notifies the parent when reconnection is required and does not fall back to another communication identity.
- Restricted Gmail scopes require Google verification and the applicable CASA security assessment before public launch.
- Gmail data use, retention, and deletion must match the published privacy notice.

## Onboarding

- Complete customer onboarding, including communication-platform selection.
- Personal vow onboarding stays separate from official communications.
- MyVow-provided communication email provisioning remains unavailable until the customer-facing domain is chosen.
- Historical communication import controls are not part of the current pilot.

## Synchronization and mobile

- The pilot uses Vercel Schedules on Hobby every 15 minutes.
- Gmail Pub/Sub remains the planned commercial-scale synchronization architecture, with scheduled sync as fallback.
- Native iOS and Android apps and mobile push notifications are future work.
- Do not create extra OAuth clients until native apps are built.

## Retention and deletion

- Official communications may be archived. Ordinary deletion of official communications is prohibited.
- Private Sage chats may be deleted without removing the general ledger.
- Legal hold, authorized retention, and account-deletion procedures need a written policy before public launch.
- Production evidence must not be deleted as part of pilot testing.
