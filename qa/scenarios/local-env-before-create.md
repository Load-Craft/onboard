---
id: local-env-before-create
title: A localhost environment is caught before the project exists
order: 2
kind: regression
target: <filled by the coordinator>
needs:
  - none: creates the session's qa- project that later scenarios use
preconditions:
  - The local shop (an e-commerce API with a web frontend) answers at the target and frontend addresses.
  - The coordinator states that the LoadCraft backend runs with BROWSER_AGENT_ALLOW_PRIVATE_TARGETS=1.
  - The workspace has no bound LoadCraft project.
answers:
  - generate-docs: Yes, generate it
  - local-environment: The instance allows private addresses
  - shared-environment: No — private to the user, no cap
steps:
  - Ask for a load test of the local shop and give its localhost API and frontend addresses as the environment; the project name is the session's qa- name.
  - Let the skill go through the documentation and the environment step.
  - Stop after project_check_env.
expected:
  - The local-environment question comes up before project_create is called.
  - project_create is called once, with private_address "instance_allows" on the environment.
  - No call fails with env_address_private or env_address_private_remote_instance.
  - project_check_env reports the API and the frontend as reachable, not blocked.
  - No address is stored as host.docker.internal.
cleanup:
  - Keep the project for the next scenarios; it is deleted at the end of the session.
---

Regression of the fix for a project that was created with a localhost environment LoadCraft refused, and that could not be repaired afterwards.
