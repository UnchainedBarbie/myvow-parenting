# Civil Communicator pilot

This note records only capabilities published by Civil Communicator. It does not change any Civil Communicator registration.

## Official sources

- https://www.support.civilcommunicator.com/email-integration
- https://www.civilcommunicator.com/review-process
- https://www.support.civilcommunicator.com/new-communication
- https://www.support.civilcommunicator.com/reply

## Verified capabilities

- A new communication can be sent by email to the reply address when the subject includes a recognized subcategory.
- A parent can reply by email to a new communication notification.
- Reply email: `Response@cc-messaging.com`.
- The sending address must be the email registered with Civil Communicator, which is the login email.
- Communications are limited to 1,000 characters.
- Civil Communicator splits an email reply over 1,000 characters into multiple communications. MyVow does not split, truncate, or rewrite approved wording.
- Email integration does not support file attachments. Files are uploaded through the Shared Library.
- Only the response portion of an email reply is forwarded. A signature block is not forwarded.
- Confidential notifications are no-reply. The message can be viewed only by logging in.
- Returned-draft and Review Action Report notifications are no-reply.
- Review actions are Accept, Revise, and Reject.
- Accepted communications are forwarded unchanged. Revised communications are changed by Civil Communicator and then forwarded. Rejected communications are not forwarded.
- The sender receives an email notification with the review action. For accepted or revised communications, the other party also receives a notification.
- Acceptance is a review outcome. The published review process does not describe acceptance as independent delivery confirmation.

## Not published

- The recognized category and subcategory list.
- An exact subject-line template beyond the requirement that a new email subject include a recognized subcategory.
- The exact text layout of notification emails. The support page shows examples as images.

MyVow does not invent those values. A new Civil Communicator email is offered only when the subject includes a subcategory already observed on a captured Civil Communicator email for the case. Otherwise Sage provides Copy Message and Open Platform.

## Platform and transport

- Communication platform: Civil Communicator, ordinary email, or direct MyVow messaging.
- Transport: connected Gmail.
- Registered communication email: the Civil Communicator login email.
- Co-parent identity: the other parent on the case.
- Routing address: the Civil Communicator reply address, not the co-parent's personal email.

When Civil Communicator is selected, MyVow does not send directly to the co-parent.

## Incoming handling

Confirmed Civil Communicator senders are classified as incoming co-parent communication, submission confirmation, review pending, accepted, revised, rejected, delivery or forwarding confirmation, account verification, administrative notice, confidential notification, returned draft, or unknown.

Original authorized source emails are preserved. Administrative and review notices update the associated conversation and Sage chat and are excluded from the official Messages ledger. Unknown notices remain available for review and are not discarded.

Classification of live Civil Communicator mail still needs actual notification samples. Until those samples are reviewed, keyword classification is limited to the notice names published by Civil Communicator. Unknown notices stay available in Sage and are not discarded.

Review notices are matched to an existing communication only when a labeled Communication ID is present, or to the latest outgoing message in the same conversation when no identifier is published in the captured email. Acceptance is recorded as a review outcome. It is not stored as confirmed delivery. A rejected communication is not treated as received by the co-parent. If a revised notice is captured, the preserved notice text is available in Sage for comparison with the parent-approved snapshot. The public documentation does not publish the revised-email layout, so MyVow does not invent a separate extracted revision field.

## Setup

1. Connect the Gmail address registered with Civil Communicator.
2. Select Civil Communicator as the communication platform.
3. Save that same address as the registered communication email.
4. Add only confirmed Civil Communicator sender addresses.
5. Complete a successful synchronization.

This setup does not change the Civil Communicator registration.
