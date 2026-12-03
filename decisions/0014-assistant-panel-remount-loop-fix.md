# 0014 — Fix an infinite remount loop in the Assistant panel

## Context

Live-testing `decisions/0013`'s model-selection UI in a real running
`npm run dev` instance (never previously done for this app — every prior
verification stopped at typecheck/tests/build) surfaced that the Assistant
panel never actually works: it's stuck on "Loading provider status…"
forever, in every build, not just this feature's. Root cause was in
`App.tsx`, pre-existing and unrelated to `decisions/0013`.

## The bug

```tsx
<SourceList onChange={() => setSourcesVersion((v) => v + 1)} />
...
<AssistantPanel key={sourcesVersion} />
```

`SourceList` wraps its own refresh in `useCallback(..., [onChange])` and
re-runs it in a `useEffect(() => { refresh() }, [refresh])`. The inline
arrow passed as `onChange` gets a new identity on every `App` render, so:

`App` renders → new `onChange` → `SourceList`'s `refresh` identity changes →
its effect re-fires → `onChange()` → `setSourcesVersion` → `App` re-renders →
new `onChange` → ... forever, with no terminating condition.

Because `AssistantPanel` is `key`'d on `sourcesVersion`, every tick of this
loop unmounts and remounts it from scratch, so `ProviderSettings`'s own
`useEffect(() => { listProviders(); refresh() }, [])` fires and starts
resolving, but is torn down again before React ever commits the result —
`status` never stays non-null long enough to render anything past the
"Loading…" fallback. Confirmed via a CDP connection to the live renderer
(no DevTools access was available through computer-use's background app
control, which repeatedly misreported a nonexistent system dialog): with
temporary `console.log`s in the mount effect and `refresh()`, the logs
showed continuous mount/call cycles — not a single hang. The loop also
produced enough renders per second that the dev log output exceeded
3&nbsp;MB in ~2.5 seconds, visible as elevated CPU/fan from the OS during
the session.

This affects production the same as dev — the instability isn't a
StrictMode artifact, it's the dependency chain itself, which runs
identically with or without double-invocation.

## Fix

Give `onChange` a stable identity with `useCallback(..., [])` in `App.tsx`
(`setSourcesVersion`'s setter identity from `useState` is already stable),
so `SourceList`'s effect only runs once and `AssistantPanel` only remounts
when `sourcesVersion` actually changes (i.e., sources really changed) —
which is the intended behavior.

## Verification

- `npm run typecheck`, `npm test` (42/42), and `npm run build` all pass
  unchanged — this is a pure runtime fix with no interface it.
- Live-verified in a running `npm run dev` Electron window (via CDP and
  computer-use screenshots): after the fix, the Assistant panel settles
  immediately — Provider dropdown, Model field (showing
  `decisions/0013`'s work), and the "no key set" status line all render
  correctly on first paint, with no remount churn in the console.
- No automated test previously caught this because the unit-test suite
  (`decisions/0012`) exercises `workspace.ts` and the AI adapters directly
  against a mocked `electron`/`fetch` — it never renders the React tree.
  This class of bug (an effect-dependency remount loop) is a gap a
  component-level render test would close; adding one is future work, not
  done here, since this fix is scoped to closing the bug actually found.
