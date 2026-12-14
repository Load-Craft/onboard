---
id: band-phrase-click
title: The band's setup hint and its click, checked indirectly
order: 1
kind: indirect
target: <filled by the coordinator>
needs:
  - none: runs first, before any qa- project is bound in the workspace
preconditions:
  - The local shop workspace has no bound LoadCraft project (no loadcraft/project.json).
answers:
  - none: nothing is asked
steps:
  - Call process_get_status and read loadcraft/.cache/state.json, if it exists.
expected:
  - process_get_status reports no bound project, so the plugin is in its setup state, the state the band shows its setup hint in.
  - "unverifiable: the band starts with the line ── LoadCraft ── and ends with the hint → say: „create project”. Indirect evidence is the setup state above."
  - "unverifiable: a click on the phrase puts the bare phrase into an empty prompt and sends nothing; with a draft, it leaves the draft and shows a notice. Covered by the mod's hook tests, not by an agent."
cleanup:
  - none
---

The band and the prompt are not visible to an agent. This scenario only confirms the state in which the hint is drawn, and records the rest as not verifiable automatically.
