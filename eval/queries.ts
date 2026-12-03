export interface EvalQuery {
  id: string
  query: string
  // Corpus file names (relative to eval/corpus/) considered a correct hit.
  // Most queries have exactly one; a couple of broader ones allow either of
  // two documents since the topic genuinely spans both.
  expectedFiles: string[]
  // When set, the matched chunk's heading (ChunkRow.location) must contain
  // this substring (case-insensitive). This is what actually stresses the
  // ranker: most corpus documents only cover one topic, so finding the
  // right *file* is close to trivial. Finding the right *section* within a
  // multi-section PRD or notes doc is the realistic retrieval problem.
  expectedLocationContains?: string
  notes?: string
}

// A deliberately mixed set: some queries reuse wording close to the source
// text (easy for BM25 keyword matching), others paraphrase the way a PM
// would actually ask (the harder, more realistic case). The split is what
// makes the aggregate score meaningful rather than inflated.
export const QUERIES: EvalQuery[] = [
  {
    id: 'onboarding-problem',
    query: 'why are we redesigning the mobile onboarding flow',
    expectedFiles: ['prd-mobile-onboarding.md'],
    expectedLocationContains: 'Problem'
  },
  {
    id: 'onboarding-non-goals',
    query: 'what are the non-goals for the onboarding project',
    expectedFiles: ['prd-mobile-onboarding.md'],
    expectedLocationContains: 'Non-goals'
  },
  {
    id: 'onboarding-success-metrics',
    query: 'how will we measure success of the onboarding redesign',
    expectedFiles: ['prd-mobile-onboarding.md'],
    expectedLocationContains: 'Success metrics'
  },
  {
    id: 'onboarding-risk',
    query: 'security risk in the onboarding PRD',
    expectedFiles: ['prd-mobile-onboarding.md'],
    expectedLocationContains: 'Risks'
  },
  {
    id: 'interviews-first-week',
    query: 'what did customers say about their first week using the product',
    expectedFiles: ['customer-interview-notes-oct.md']
  },
  {
    id: 'interviews-priya-churn',
    query: "why did Priya's team almost leave",
    expectedFiles: ['customer-interview-notes-oct.md'],
    expectedLocationContains: 'Priya'
  },
  {
    id: 'interviews-common-themes',
    query: 'common themes across the october customer interviews',
    expectedFiles: ['customer-interview-notes-oct.md'],
    expectedLocationContains: 'Common themes'
  },
  {
    id: 'roadmap-q2',
    query: "what's planned on the roadmap for Q2",
    expectedFiles: ['roadmap-h1-2026.md'],
    expectedLocationContains: 'Q2'
  },
  {
    id: 'roadmap-out-of-scope',
    query: 'what is explicitly out of scope for the first half of 2026',
    expectedFiles: ['roadmap-h1-2026.md'],
    expectedLocationContains: 'Explicitly out of scope'
  },
  {
    id: 'competitive-pricing',
    query: 'how does competitor pricing compare to ours',
    expectedFiles: ['competitive-notes-pricing.md'],
    notes: 'Paraphrase risk: corpus says "pricing", a literal "prices" query would not BM25-prefix-match it.'
  },
  {
    id: 'competitive-sso',
    query: 'do we offer SSO and audit logs',
    expectedFiles: ['competitive-notes-pricing.md']
  },
  {
    id: 'checkout-root-cause',
    query: 'root cause of the checkout failures',
    expectedFiles: ['bug-triage-notes-checkout.md'],
    expectedLocationContains: 'Root cause'
  },
  {
    id: 'checkout-followup',
    query: 'follow-up fix for the currency checkout bug',
    expectedFiles: ['bug-triage-notes-checkout.md'],
    expectedLocationContains: 'Fix and follow-up'
  },
  {
    id: 'okr-support-tickets',
    query: 'Q4 OKRs for reducing support tickets',
    expectedFiles: ['okrs-q4.md'],
    expectedLocationContains: 'reduce support load'
  },
  {
    id: 'okr-pricing-slip',
    query: 'why did the pricing page experiments slip in Q4',
    expectedFiles: ['okrs-q4.md'],
    expectedLocationContains: 'Notes on scoring'
  },
  {
    id: 'launch-go-criteria',
    query: 'what has to be true before we can ship the launch',
    expectedFiles: ['launch-readiness.pdf'],
    expectedLocationContains: 'Page 1',
    notes: 'PDF fixture: tests page-level citation, not a heading.'
  },
  {
    id: 'launch-rollback-owner',
    query: 'who decides to roll back a bad launch',
    expectedFiles: ['launch-readiness.pdf'],
    expectedLocationContains: 'Page 2',
    notes: 'PDF fixture: tests page-level citation, not a heading.'
  }
]

// Questions nothing in the corpus answers. BM25/FTS always returns its best
// available match regardless of whether that match is actually relevant —
// there's no confidence threshold in db.ts's search(), so these aren't
// scored as recall misses (that would be meaningless: there's no correct
// file to recall). They exist so the eval reports, for each, what the
// retriever surfaces and at what score, as a check on whether a user's
// ContextPicker could be handed a confidently-wrong top result for a
// question the workspace doesn't cover. This is the retrieval-side half of
// the MVP's "detect unsupported answers" measure — the AI-answer half (does
// the model say "I don't know" rather than fabricate) needs a live model
// call and is instead covered by Task 5 of the Phase 0 PM test plan.
export const NEGATIVE_QUERIES: EvalQuery[] = [
  {
    id: 'negative-parental-leave',
    query: 'what is our parental leave policy',
    expectedFiles: [],
    notes: 'No HR/policy doc in the corpus.'
  },
  {
    id: 'negative-oncall-rotation',
    query: 'what is the engineering on-call rotation schedule',
    expectedFiles: [],
    notes: 'OKRs mention on-call pages, not a rotation schedule — a plausible near-miss.'
  },
  {
    id: 'negative-runway',
    query: 'how much runway do we have left',
    expectedFiles: [],
    notes: 'No finance doc in the corpus.'
  },
  {
    id: 'negative-marketing-budget',
    query: "what's next year's marketing budget",
    expectedFiles: [],
    notes: 'No budget doc in the corpus.'
  },
  {
    id: 'negative-legal-contract',
    query: 'what did legal say about the new vendor contract terms',
    expectedFiles: [],
    notes: 'No legal doc in the corpus.'
  }
]
