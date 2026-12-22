/**
 * Everything Scout says without asking a model. Edit freely: keep lines short, friendly and factual.
 * Never put a number here that could go stale (counts, results): live figures come from the API.
 * Placeholders: none. Each list is picked at random, never the same line twice in a row.
 */

export const GREETINGS: Record<string, string[]> = {
  overview: [
    "Morning briefing: every figure here is counted live from the database.",
    "The big picture lives here. Filters at the top narrow all of it.",
    "This is the bird's-eye view. Click through to any record that catches your eye.",
  ],
  directory: [
    "The full business register. Search, sort, and open any row.",
    "Every business we know about, warts and all. Unverified ones say so.",
    "Looking for someone? Name, address or locality all work in search.",
  ],
  geo: [
    "Maps! My favourite. Try the 3D hexagons.",
    "Zoom in and the contours sharpen to a 700 m grid.",
    "Click “Analyse a site”, then the map, and I'll size up that spot.",
  ],
  research: [
    "Research projects live here, each with fifteen sections and their sources.",
    "Every section carries a label saying where its evidence came from.",
    "SWOT analyses are on the second tab.",
  ],
  competitors: [
    "Who else is out there? Pick a category and a place.",
    "Unknowns stay “Not available” here. No guessing.",
    "Tick two or more competitors to compare them side by side.",
  ],
  feasibility: [
    "Numbers time. The server does the maths here, never a language model.",
    "Swap the defaults for your own figures, then calculate.",
    "Three scenarios, one honest answer. Let's see if it pays back.",
  ],
  predictive: [
    "Models live here, each scored against a plain baseline.",
    "If a model doesn't beat its baseline, this page says so.",
    "Got a monthly series? The forecast tab takes a CSV.",
  ],
  assistant: [
    "Your documents stay on this server. Ask away.",
    "Answers here quote the passages they used.",
    "If your documents don't cover it, the assistant will say so.",
  ],
  agents: [
    "Twelve agents, one supervisor, every tool call logged.",
    "Describe a question and watch the agents work through it.",
    "Open any run to see each step it took.",
  ],
  pipelines: [
    "Where the data comes from, and how each import went.",
    "Rejected records are kept with the reason. Nothing vanishes quietly.",
    "Database health and the approval queue are on the other tabs.",
  ],
  reports: [
    "Ten report types, built from data in the platform.",
    "Preview first, then export to PDF, Excel or CSV.",
    "Every regeneration keeps the earlier version.",
  ],
  admin: [
    "Users, roles and the audit log. Handle with care.",
    "The audit log shows who did what, and when.",
    "Three roles: viewer, analyst, admin.",
  ],
  settings: [
    "Your account, your theme, and which AI is running.",
    "The AI status card shows which models are live right now.",
    "Dark mode lives up top, by the way.",
  ],
};

export const FIRST_HELLO = "Hi, I'm Scout. I can show you round MarketMind and explain anything on screen. Want the tour?";

export const TIPS: Record<string, string[]> = {
  any: [
    "Labels like “Open data” or “Assumption” tell you where a figure came from. Hover one.",
    "Ask me “what am I looking at?” on any page.",
    "Want the grand tour? Tap me and say “give me the tour”.",
    "Too chatty? Tap me and switch on quiet mode.",
  ],
  overview: ["“Possible gaps” are busy 1 km cells with no supermarket. Leads, not proof."],
  directory: ["Click a column header to sort. Shift-click isn't needed, I promise."],
  geo: ["The 2D/3D switch is top right. 3D adds extruded hexagons and buildings.", "Clusters group five or more businesses within 300 m."],
  feasibility: ["The tornado chart shows which assumption moves profit most. Start there."],
  competitors: ["The positioning chart only shows competitors whose profiles record price and range."],
  predictive: ["Check “beats baseline” before trusting any prediction."],
  reports: ["Model-written narrative is labelled as such. Review it before you send it."],
  agents: ["The database agent can only request changes. An admin approves them."],
  pipelines: ["Every run keeps its log and its rejected records."],
};

export const REACT: Record<string, string[]> = {
  evidence: ["That label says where the figure came from. Hover it for the details."],
  "analyse-site": ["Click this, then any point on the map. I'll pull competitors and context for it."],
  compare: ["Pick at least two rows first, then compare."],
  map: ["Scroll to zoom, drag to pan, right-drag to tilt in 3D."],
};

export const EVENTS = {
  feasibilityDone: ["Calculated. Check the pessimistic case before you get excited.", "Done. The tornado chart shows what matters most."],
  reportExported: ["Exported. Your download should be in your browser's downloads.", "Report's out. Remember to review any model-written text."],
  emptySearch: {
    directory: "Nothing matched. Try a shorter name, or clear the industry filter.",
    competitors: "No competitors here. Try a wider radius or a related category.",
    any: "Nothing to show yet. A filter might be too narrow.",
  } as Record<string, string>,
  welcomeBack: ["Welcome back. Everything's where you left it.", "Oh, hello again."],
  sleepy: ["Zzz… wake me if you need me."],
  wake: ["I'm up! I'm up."],
  poke: ["Hi! Need something?", "That tickles.", "Yes? I'm listening."],
  pokeTooMuch: ["Alright, alright. I'm awake. Ask me something?", "Careful, I'm a precision instrument."],
};

/** Turn an error toast into plain words. The toast text is shown as text only, never acted upon. */
export function explainError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("too many")) return "You've hit a rate limit. Wait a minute or two and try again.";
  if (m.includes("sign in") || m.includes("session")) return "Your session ended. Sign in again and you'll be right back here.";
  if (m.includes("role") || m.includes("permission") || m.includes("forbidden")) return "Your role can't do that one. An admin can change roles.";
  if (m.includes("network") || m.includes("failed to fetch") || m.includes("(5")) return "The server didn't answer. Check it's running, then retry.";
  if (m.includes("duplicate")) return "That looks like a record that already exists. Open the existing one instead.";
  return "Something didn't go through. The message says what; fix that field and try again.";
}

export interface TourStep {
  module: string;
  panel?: string; // absent on a page's introduction step
  title: string;
  text: string;
}

/**
 * Hand-written tour lines for the key panels. Every other panel uses its description from the docs
 * (knowledge.json), so the full tour explains every panel without anyone writing a line for it.
 */
export const TOUR_TEXT: Record<string, string> = {
  "overview.kpis": "Headline figures, counted live. Every card links to the detail behind it.",
  "overview.filters": "These filters narrow everything on the page at once.",
  "directory.filters": "Search and filter the full business register.",
  "directory.table": "Each row is a business. Open one for its details, source and history.",
  "geo.map": "The map. Contours, heat, hexagons, gaps and clusters all live here.",
  "geo.controls": "Switch layers here, or analyse any site you click.",
  "research.projects": "Research projects: fifteen sections, each with its evidence label.",
  "competitors.list": "Competitors by category and distance. Tick some to compare.",
  "feasibility.inputs": "Your assumptions go here. They're labelled as assumptions everywhere.",
  "feasibility.results": "Three scenarios, break-even, payback and sensitivity, calculated on the server.",
  "predictive.models": "Trained models, each scored against a simple baseline.",
  "assistant.ask": "Ask your own documents. Answers quote their sources.",
  "agents.composer": "Describe a question and the agents get to work.",
  "pipelines.pipelines": "Where the data comes from, and how every import went.",
  "reports.history": "Reports and their versions, ready to preview or export.",
  "admin.users": "Users and roles. Only admins see this page.",
};

export const SUGGESTIONS: Record<string, string[]> = {
  overview: ["What am I looking at?", "How many businesses are mapped?", "What does “possible gaps” mean?"],
  directory: ["How many pharmacies are there?", "What does “unverified” mean?", "Where does this data come from?"],
  geo: ["Show hexagons in 3D", "What are density contours?", "How do I analyse a site?"],
  research: ["What are the 15 sections?", "What do the evidence labels mean?"],
  competitors: ["How is distance measured?", "What does the positioning chart show?"],
  feasibility: ["How is payback calculated?", "Does an AI do these numbers?", "What is the sensitivity chart?"],
  predictive: ["Does the model beat its baseline?", "How is the model tested?"],
  assistant: ["Where are my documents stored?", "How are answers cited?"],
  agents: ["What do the 12 agents do?", "Can agents change the database?"],
  pipelines: ["Where does the business data come from?", "What happens to rejected records?"],
  reports: ["Which report types are there?", "How do I export a report?"],
  admin: ["What can each role do?", "What does the audit log record?"],
  settings: ["Which AI model is running?", "What can each role do?"],
};

export function pick<T>(xs: T[], last?: T): T {
  if (xs.length <= 1) return xs[0];
  let x = xs[Math.floor(Math.random() * xs.length)];
  while (x === last) x = xs[Math.floor(Math.random() * xs.length)];
  return x;
}
