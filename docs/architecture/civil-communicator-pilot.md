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

## Observed email formats

Confirmed service senders:

- `response@cc-messaging.com`
- `no-reply@cc-messaging.com`

Both addresses can send communications or review notices. Classification uses the email content, not the sender alone.

Incoming co-parent notifications include the actual communication body, then labeled fields such as Comm ID, Category, Sub-Category, From, and File. The service address is the transport sender. The From field is the actual author.

Review Action Reports use Review Action, and may also include Review Code, Review Comment, Forwarded, Conversation ID, Subject, From, and File Referenced. Conversation ID and Comm ID are different identifiers. Comm IDs inside reviewer comments are not the identifier of the communication under review.

Observed category combinations, not an exhaustive list:

- Finance → Expenses
- Legal → Conferral

An Accepted action can include a Minor Revision code and forwarded wording. Rejected communications are not forwarded.

## Not published

- The complete recognized category and subcategory list.
- An exact subject-line template beyond the requirement that a new email subject include a recognized subcategory.

A new Civil Communicator email is offered when the subject includes an observed subcategory, including Expenses or Conferral, or a subcategory already captured for the case. Otherwise Sage provides Copy Message and Open Platform.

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

Incoming communications store the extracted body in Messages and keep the complete original MIME separately. Review notices are excluded from the official Messages ledger.

Review notices are matched only by a labeled Comm ID on an official communication. Other review notices with the same Comm ID are ignored. If the identifier is missing, unmatched, or matches more than one communication, the notice is retained and marked for review. Acceptance is recorded as a review outcome. It is not stored as confirmed delivery. A rejected communication is not treated as received by the co-parent. Forwarded wording is stored separately and never overwrites the parent-approved or submitted wording.

## Setup

1. Connect the Gmail address registered with Civil Communicator.
2. Select Civil Communicator as the communication platform.
3. Save that same address as the registered communication email.
4. Civil Communicator mail is recognized from `response@cc-messaging.com` and `no-reply@cc-messaging.com`. Additional confirmed senders may be added.
5. Complete a successful synchronization.

This setup does not change the Civil Communicator registration.
