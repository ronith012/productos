# Triage notes: checkout failures

## Summary

A spike in failed upgrade attempts started three days ago, affecting
roughly four percent of users who try to move from the free plan to a paid
plan. The failures are concentrated among users paying with cards issued
outside the country our billing provider defaults to.

## Investigation

Logs show the payment provider returning a currency-mismatch error that
our checkout form does not surface to the user — they just see a generic
"something went wrong" message and usually give up rather than retry. The
underlying cause traces back to a billing provider configuration change
two weeks ago that was not caught because our automated checkout tests
only exercise the default currency.

## Root cause

The root cause is a missing currency parameter in the upgrade request sent
from the client, which the billing provider used to infer automatically
but now requires explicitly after their configuration change. Because nothing
in the request was technically invalid, our error handling treated it as a
generic failure instead of surfacing the real reason.

## Fix and follow-up

The immediate fix sends the workspace's billing currency explicitly on
every upgrade request. As a follow-up, the team agreed to add currency
variation to the automated checkout test suite so a provider-side change
like this is caught before it reaches production again.
