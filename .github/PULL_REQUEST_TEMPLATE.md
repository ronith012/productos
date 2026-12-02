**What this changes and why**

**How you tested it**
(`npm run typecheck`, `npm run build`, manual run — note anything you
couldn't test, e.g. a real AI call without a key)

**Decision record**
Does this need a new or updated entry under `decisions/`? If yes, link it.

**Checklist**
- [ ] `npm run typecheck` passes
- [ ] `npm run build` passes
- [ ] No API key, secret, or real credential is added anywhere in the diff
- [ ] Any change to `src/preload/index.ts` or `src/main/index.ts` keeps the
      narrow IPC surface (no passthrough to raw `ipcRenderer`/`ipcMain`)
