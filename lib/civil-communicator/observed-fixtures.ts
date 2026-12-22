/** Sanitized fixtures based on observed Civil Communicator email formats. */

export const INCOMING_EXPENSES = {
  fromEmail: "response@cc-messaging.com",
  subject: "Expenses",
  text: `I purchased the supplies for Ashley's home room teacher.

Comm ID: 625818
Category: Finance
Sub-Category: Expenses
From: Kevin
File: No
Login to access any referenced files.

How to Respond:
Reply to Comm ID
Or
Reply to this email notification.`,
};

export const INCOMING_EXPENSES_HTML = {
  fromEmail: "response@cc-messaging.com",
  subject: "Expenses",
  html: `<p>I purchased the supplies for Ashley's home room teacher.</p>
<p>Comm ID: 625818<br>
Category: Finance<br>
Sub-Category: Expenses<br>
From: Kevin<br>
File: No<br>
Login to access any referenced files.</p>
<p>How to Respond:<br>
Reply to Comm ID<br>
Or<br>
Reply to this email notification.</p>`,
};

export const ACCEPTED_CONFERRAL = {
  fromEmail: "no-reply@cc-messaging.com",
  subject: "REVIEWED - Conferral",
  text: `Review Action Report

Review Action:
Accepted

View Review Action Report

Comm ID: 568786
Category: Legal
Sub-Category: Conferral
From: Allison

Reply to Comm ID`,
};

export const ACCEPTED_MINOR_REVISION = {
  fromEmail: "no-reply@cc-messaging.com",
  subject: "REVIEWED - CMAS Testing",
  text: `Review Action Report

Review Action:
Accepted

Review Code:
Minor Revision

Review Comment:
Please keep the request focused on the testing schedule.

Forwarded:
The CMAS testing window is next week.

Please confirm whether Thursday still works for pickup.

Conversation ID: 80589046635
Subject: CMAS Testing
From: Allison Spink
File Referenced: No`,
};

export const REJECTED_WITH_COMMENT_IDS = {
  fromEmail: "no-reply@cc-messaging.com",
  subject: "REVIEWED - Expenses",
  text: `Review Action Report

Review Action:
Rejected

Review Code:
Passive Aggressive
Repetitive

Review Comment:
This repeats the request in Comm ID: 111111 and Comm ID: 222222.
Please do not restate the same demand.

The earlier communications already covered this topic.

Forwarded:
Rejected - The communication was not forwarded.

Comm ID: 625900
Category: Finance
Sub-Category: Expenses
From: Allison`,
};

export const ACCEPTED_MINOR_REVISION_HTML = {
  fromEmail: "no-reply@cc-messaging.com",
  subject: "REVIEWED - CMAS Testing",
  html: `<p>Review Action Report</p>
<p>Review Action:<br>Accepted</p>
<p>Review Code:<br>Minor Revision</p>
<p>Review Comment:<br>Please keep the request focused on the testing schedule.</p>
<p>Forwarded:<br>The CMAS testing window is next week.</p>
<p>Please confirm whether Thursday still works for pickup.</p>
<p>Conversation ID: 80589046635<br>
Subject: CMAS Testing<br>
From: Allison Spink<br>
File Referenced: No</p>`,
};

export const REVISED_WITH_CODES = {
  fromEmail: "no-reply@cc-messaging.com",
  subject: "REVIEWED - Conferral",
  text: `Review Action Report

Review Action:
Revised

Review Code:
Assuming
Confrontational
Documenting
Lacking Documentation
Not on Topic
Passive Aggressive
Future Unknown Code

Review Comment:
Please remove the characterization and keep the request to one topic.
The earlier note in Comm ID: 333333 is not the communication under review.

Forwarded:
Please confirm the Friday pickup time.

If Friday does not work, please propose another time.

Comm ID: 568900
Category: Legal
Sub-Category: Conferral
From: Allison`,
};
