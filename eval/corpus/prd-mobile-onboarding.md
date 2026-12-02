# Mobile onboarding redesign

## Problem

New users who sign up through the mobile app are dropping off before they
reach their first "aha" moment. Session replays show people stalling on the
permissions screen and abandoning the app before ever creating a project.
Support tickets tagged "confused" or "can't find" have tripled since the
last redesign of the signup flow, and several reviews on the app stores
mention the setup process feeling long and repetitive.

## Goals

- Reduce time from first launch to first created project.
- Cut the number of screens a new user must pass through before they see
  value, without skipping required consent steps.
- Make it obvious what the app does within the first ten seconds.

## Non-goals

This project does not cover the desktop onboarding flow, which already
performs acceptably. It also does not include building a referral or
invite system, and it does not change the account recovery flow — both are
tracked separately and are out of scope for this redesign.

## Requirements

The new flow must collect only the minimum information required to create
a workspace. Permission requests (camera, notifications) must be deferred
until the feature that needs them is actually used, not requested upfront.
A lightweight product tour should run the first time a user reaches the
main workspace screen, and it must be dismissible at any point.

## Success metrics

The primary metric is activation rate: the share of new signups who create
at least one project within their first session. We are also tracking
time-to-first-project and the drop-off rate at each onboarding screen.
A secondary metric is seven-day retention for users who complete onboarding
versus those who abandon partway through.

## Risks

The biggest risk is that deferring permission requests could break
features that silently depend on them being granted early, so those need
an audit before launch. There is also a security consideration: the
simplified signup must not weaken email verification, since that is also
used for account recovery. Shipping without resolving these risks could
let unverified accounts into paid workspaces.
