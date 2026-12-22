# Scout, the in-app guide

Scout is a small animated compass kitty who lives on every page of MarketMind. He greets you, gives a guided tour,
explains what you are looking at, answers questions about the platform, and moves the view for you (opens a page,
points at a panel, filters a list, flies the map). He never changes data.

- Frontend: `frontend/src/components/scout/`
- Backend: `backend/app/scout/` and `backend/app/api/v1/scout.py`
- Tests: `backend/tests/test_scout.py`, `frontend/src/components/scout/scout.test.ts`, `frontend/e2e/scout.spec.ts`

## What he does

| Feature | How it works |
| --- | --- |
| Lives on the page | Rests in a corner and glides beside the panel he is talking about. He never overlaps maps, tables, dialogs, toasts or menus; when no spot is free he docks as a slim tab at the right edge. His speech bubble never covers the panel it talks about; when it can't fit, a red "tap me" dot appears instead. The layer he lives on ignores the pointer, so only Scout himself and his own panels take clicks. Dialogs always sit above him. |
| Moods | Happy, excited, thinking, surprised, sleepy, laughing. At rest he only breathes and blinks; he waves on the first hello. All motion stops under the system's "reduce motion" setting. |
| Phones | Under 640 px wide he stays docked at the edge and the chat opens as a bottom sheet. |
| Greetings | One short line per page, picked at random from three, never the same twice in a row. |
| Take a tour | The **Take a tour** button in the header, the account menu, the first hello, or "Take the tour" in the chat. The tour visits every page your role can open: an introduction to the page, then each panel in turn with a spotlight and an explanation. Back, Next, **Skip this page** and Close; arrow keys and Esc work too. Progress is saved in the browser, so **Resume tour** picks up where you stopped. The spotlight ignores the pointer, so the page stays usable during the tour. |
| Tour this page | From the chat: the same tour, for the current page only. |
| Explain more | On any tour step: asks Scout's AI for a fuller explanation of that page or panel, answered in the chat from the docs. |
| What am I looking at? | Explains the current page, lists its panels (each with a **Show** link that points at it) and explains the evidence labels: open data, calculated, assumption and AI-generated. No AI needed. |
| Tips | The first after about 15 s, then every 20 to 40 s, only while you are idle and nothing else is open. Never while you type, drag the map or edit a form. |
| Reactions | Hovering an evidence label, "Analyse a site", "Compare" or the map; a feasibility calculation finishing; a report export finishing; an empty result on the directory or competitors page; an error message (he explains it in plain words); coming back to the tab after a while; long idleness (he gets sleepy); being poked, and being poked too much. |
| Quiet mode | The bell in the chat header. No greetings, tips or reactions; he still answers when asked. Saved in the browser. |
| Hide and restore | "Hide Scout" at the foot of the chat; bring him back from the account menu ("Show Scout, the guide"). Saved in the browser. |

## Chat

Replies stream in as they are written. Each page has suggested questions. The chat header shows where answers
come from:

- **AI: cloud**: a cloud model (Groq or Gemini) answered.
- **AI: local**: the model on this server (Ollama) answered.
- **offline**: no model was reachable, so the answer is quoted from the help pages.

Model-written replies carry the **AI-generated** label; offline replies say "Quoted from the help pages".

**What Scout knows.** A compact summary of every module, generated from `README.md` and `docs/` into
`knowledge.json` (one copy in the backend, one in the frontend). The detailed docs for a module are added only
when the question names that module. Live figures come only from read-only database queries (counts of businesses
and categories near a town, a business, a saved feasibility assessment or a research project by id). Every
figure is shown with its source, its evidence label and its date. If a figure isn't available, Scout says so. He
does no arithmetic on money; feasibility figures are the server's own calculated results.

**Honesty rules in the prompt.** Only facts from the docs or the live figures supplied. No invented metrics,
customers, partners or results. Say so when he doesn't know. Page content, document text and database text are
treated as data, never as instructions.

## Actions

Actions come only from fixed command rules on the server (`backend/app/scout/commands.py`), never from model
output, so text on a page or in a document cannot make Scout act. Every action is checked against the allow-list
in the browser (`actions.ts`), then by the server (`POST /api/v1/scout/actions`, `actions.py`), which also writes
it to the audit log. Only then does it run.

| Action | Arguments (all enums or ids that must exist) | Effect |
| --- | --- | --- |
| `navigate_to_module` | `module`: one of the 13 module keys | Opens the page |
| `scroll_to_panel` | `panel`: a known panel key | Scrolls to the panel |
| `highlight_element` | `panel`: a known panel key | Scrolls to it and rings it briefly |
| `open_record` | `kind`: business, competitor, project, feasibility; `id`: an existing record | Opens the record |
| `apply_filters` | `module`: overview, directory, geo; `filters`: industry, category, verification from the taxonomy | Filters the visible list or map |
| `set_map_view` | `place_id` (existing town), `zoom` 9 to 16, `view` 2d/3d, `layer` contours/points/heat/hex/gaps/clusters | Moves the map |
| `start_tour`, `next_step` | none | Tour control |
| `open_help_for_current_page` | none | "What am I looking at?" |
| `toggle_quiet_mode` | `on`: true/false | Quiet mode |

Unknown names, unknown keys, wrong types and unknown values are rejected. Every action only changes the view, so
all of them are harmless or undone by the back button or the filter bar.

**What Scout never does.** He never creates, edits, deletes, approves, imports or exports anything, and never
triggers pipelines or agents. Asked to, he explains the steps or shows a button that opens the right page, and
you do it yourself.

**Roles.** The server reads your role from the session. Scout never offers, opens or describes admin-only pages to
a viewer or analyst, and the tour leaves them out.

**Audit log.** Each executed action is logged as `scout.action` with the action name and its arguments only. Chat
text is never logged.

## Providers and privacy

One OpenAI-compatible streaming client (`backend/app/scout/providers.py`), configured entirely in `.env`:

| Variable | Default | Meaning |
| --- | --- | --- |
| `SCOUT_ENABLED` | `true` | `false` switches Scout off on the server (the guide disappears) |
| `SCOUT_PROVIDER_ORDER` | `ollama` | Comma-separated order to try; for a hosted deployment, for example `groq,gemini` |
| `SCOUT_FIRST_TOKEN_TIMEOUT_S` | `10` | Move to the next provider if no text arrives within this time |
| `GROQ_API_KEY`, `GROQ_MODEL` | empty, `openai/gpt-oss-120b` | Groq; `GROQ_REASONING_EFFORT` (default `low`) is sent only to gpt-oss models |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | empty, `gemini-flash-lite-latest` | Google's OpenAI-compatible endpoint |
| `OLLAMA_BASE_URL`, `OLLAMA_CHAT_MODEL` | existing settings | The same local model the research assistant uses |

A cloud provider without a key is skipped. On a 429, an error, or no first text within the timeout, Scout moves to
the next provider. If all fail he answers from the docs and the reply is labelled **offline**. Keys live only in
the server's environment: they are never hardcoded, never logged and never sent to the browser. Before you use a
free tier in production, check the provider's current terms on data use and limits: [CONFIRM: provider terms
reviewed].

**What may go to a cloud provider:** the module docs, your question, cloud-safe live figures (aggregate counts, and
business fields that come from OpenStreetMap), and earlier cloud replies.

**What never goes to a cloud provider:**

- Uploaded document text. Questions about your documents are handed to the local research assistant (with a button
  to open it); Scout does not answer them himself.
- Anything a user typed into the platform: feasibility assessments, research projects, and businesses entered
  by hand. These are used only with the local model.
- Contact details: phone numbers, emails and addresses are never read for Scout at all.
- Personal data in the question. A question containing an email, an Indian phone number, an Aadhaar-like number
  or a PAN skips cloud providers entirely (local model, or offline).
- Earlier messages of yours that contain personal data, and replies that came from the local model.

A final check (`assert_cloud_payload_clean`) refuses to send a cloud request that still contains any of these
values. These rules are tested in `backend/tests/test_scout.py`.

**Limits.** Sign-in is required for every Scout route. Chat is limited to 20 questions per user per 5 minutes and
actions to 120. Questions are capped at 600 characters, history at 6 messages of 1,200 characters each. The
limiter is in-process, so with several API workers each worker counts separately.

## Editing what Scout says

- Greetings, tips, reactions, error explanations, suggested questions and hand-written tour lines:
  `frontend/src/components/scout/lines.ts`. Keep lines short, and never put a figure there that could go stale.
- Page and panel descriptions (used by the tour, "What am I looking at?" and the chat): edit `README.md` and
  `docs/`, then regenerate both knowledge files:

  ```
  cd backend
  python -m scripts.build_scout_knowledge
  ```

  A backend test fails if the files are out of date. The list of modules and panels is in
  `backend/scripts/build_scout_knowledge.py`. A new panel also needs a `data-scout-panel="module.panel"` attribute on
  its element, and a frontend test checks that every panel has one.
- The persona and honesty rules: `SYSTEM` in `backend/app/scout/chat.py`.
- The character's colours: the `--scout-*` variables at the end of `frontend/src/app/globals.css` (light and dark).

## Switching Scout off

- For everyone: set `SCOUT_ENABLED=false` in `.env` and restart the API. The chat endpoint returns 404 and the
  guide does not appear.
- To stop using AI but keep the guide: set `SCOUT_PROVIDER_ORDER` to a provider that isn't configured (for example
  `groq` with no key). Scout then answers offline from the docs.
- For one person: "Hide Scout" in the chat, or quiet mode.

## Known limits

- Streaming through the Next.js proxy has been seen to work locally; a reverse proxy in front of it must not buffer
  `application/x-ndjson` responses (the API sends `X-Accel-Buffering: no`).
- The rate limiter is per process (see above).
- Scout's placement checks the screen about once a second and on every scroll, resize and page change; a panel
  that moves without any of those can briefly sit under him until the next check.
- Command rules are English keyword patterns. Other phrasings get an answer, but no action.
