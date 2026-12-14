---
id: har-import
title: Flows from a HAR recording, split per journey, with no secret leaking
order: 7
kind: happy-path
target: <filled by the coordinator>
needs:
  - local-env-before-create: the session's qa- project with its local environment
preconditions:
  - The coordinator gives the path of a HAR file recorded on the local shop's frontend with two journeys (for example browsing the catalog, then signing in and placing an order). Without it, the scenario is blocked.
answers:
  - flow-method: From a HAR recording
  - har-split: Yes
  - flows-review: I have the flows I want
steps:
  - Ask to build flows from the HAR file.
  - Show the details of each saved flow.
expected:
  - flows_import_har reads the file and asks the split question with one action group per recorded journey.
  - One flow is saved for each journey, each with pauses taken from the recording.
  - No cookie, token, password or header value from the recording appears in any tool result or in the conversation.
cleanup:
  - Delete the session's qa- project at the end of the session, after the report is written.
  - Leave the HAR file where it is.
---

The recording path, which needs neither documentation nor the LoadCraft browser.
