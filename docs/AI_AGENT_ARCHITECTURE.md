# AI agent architecture

Code: `backend/app/agents/` (`intent.py`, `tools.py`, `graph.py`). Runtime: LangGraph 1.3, one compiled state graph per
run, executed in a background thread inside the API.

## Design rule

**Agents decide what to look up; tools do the work; the language model only phrases things.** Every number in an
agent answer comes from a tool result: SQL, PostGIS, the feasibility engine or a trained model. The language model is
used in two places only:

1. Classifying the request when the keyword rules are unsure (JSON reply, checked against the allowed intents).
2. An optional three-sentence summary, labelled AI-generated, built only from the facts and estimates already in the
   answer. The prompt forbids new numbers, but this is **not** enforced in code: the summary sits next to the
   verified facts so a reader can check it.

## Flow

```mermaid
flowchart TB
  R[Request text] --> SUP[Supervisor<br/>classify intent, extract entities,<br/>pick a fixed plan]
  SUP -->|feasibility| P1[research → data_collection → data_validation →<br/>geographic → competitor → financial →<br/>ml → swot → report]
  SUP -->|competitor_analysis| P2[data_collection → data_validation →<br/>competitor → geographic]
  SUP -->|swot| P3[data_collection → data_validation → market_analysis →<br/>geographic → competitor → ml → swot]
  SUP -->|location_comparison| P4[data_validation → geographic → ml]
  SUP -->|market_research| P5[research → data_collection →<br/>data_validation → market_analysis]
  SUP -->|document_question| P6[research]
  SUP -->|database_health| P7[database]
  SUP -->|report| P8[data_collection → market_analysis → report]
  P1 & P2 & P3 & P4 & P5 & P6 & P7 & P8 --> SYN[Supervisor: synthesise<br/>verified facts · estimates ·<br/>assumptions · recommendations]
  SYN --> OUT[(agent_runs.result<br/>+ saved feasibility, SWOT, report)]
```

Intent rules are regular expressions tried in order (database health, document question, SWOT, location
comparison, feasibility, competitor analysis, report, market research); the LLM is asked only when none match. Entities (business type, place, investment in
₹ lakh or crore, rent, customers) are extracted with rules. Places are resolved against the OpenStreetMap gazetteer in
`places`, never guessed.

## The 12 agents

| Agent | Tools it calls | Output |
| --- | --- | --- |
| Supervisor | none (rules + optional LLM) | Intent, plan, final answer |
| Research | `search_sources`, `answer_from_documents` | Sources and cited passages |
| Data Collection | `count_businesses` | Competitor counts by category |
| Data Validation | `check_provenance` | Verification status and source mix, warnings about coverage |
| Market Analysis | `market_structure` | Industry, category and town breakdown |
| Geographic Intelligence | `analyse_location` | Rings, nearest competitor, anchors, indicators |
| Competitor Intelligence | `list_competitors` | Competitors with any analyst profiles |
| Financial Feasibility | `run_feasibility` | Three scenarios, saved as an assessment |
| Machine Learning | `predict_activity` | Expected vs recorded activity for the cell, with model metrics |
| SWOT Analysis | none (rules over findings) | SWOT points, each with evidence type and basis, saved |
| Report Generation | report builder | Saved report linked to the run |
| Database Management | `database_health` | Health summary; files an approval request, never acts |

## Tool guardrails

- Tools are a fixed dictionary (`TOOLS` in `tools.py`). An agent cannot call anything else.
- Each tool has a Pydantic argument model; arguments are validated before the call, and a validation failure is
  recorded as a failed step, not retried with invented values.
- Every call is written to `agent_steps` with input, output, error and duration, so a run can be audited step by step
  in the Agent workspace.
- A failing specialist does not stop the run. Its failure is listed in the recommendations and the rest continue.
- Feasibility inputs the user did not state are filled from labelled illustrative defaults and listed under
  "Assumptions", with a prompt to replace them.
- The ML agent's estimate is used only if the active model beats its mean baseline on held-out data. Otherwise the
  answer says the model was not used and why (regression test `test_ml_that_does_not_beat_baseline_is_not_used`).
- The Database Management agent can only create an `approval_requests` row. An admin approves or rejects it under
  Data pipelines → Approvals.
- At most three runs can be queued or running at once (`busy` error otherwise); the graph's recursion limit is 60.

## Language model backends

`app/rag/llm.py` picks, in order: Ollama with `OLLAMA_CHAT_MODEL` if the server answers and the model is installed;
an OpenAI-compatible endpoint if all three `EXTERNAL_LLM_*` settings are set; otherwise none. With none, intent falls
back to rules only and the summary is omitted (`llm_backend: "deterministic"`). Tests run in this mode.

## Known limits

- `granite4.1:3b` is small; its summaries can be bland or slightly off and are labelled for review.
- The plan for each intent is fixed. That makes runs predictable and auditable, but a request that needs an unusual
  combination gets the nearest plan.
- Runs are threads in the API process; a restart abandons running runs (they stay `running` in the table).
  [CONFIRM: whether to add a startup job that marks orphaned runs as failed]
