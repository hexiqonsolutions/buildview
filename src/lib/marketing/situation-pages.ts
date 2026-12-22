import type { EnquiryNeed, EnquiryRole } from "@/lib/marketing/enquiry-options";
import { LIVE_WALKTHROUGH_VIDEOS } from "@/lib/marketing/home-content";

/**
 * One page per customer situation (not per service). Each page answers one question
 * in plain words, shows a real scan, and ends in a short enquiry form.
 * Only claim what BuildView does today. Add a page here only for a genuinely
 * different problem; near-duplicate pages hurt search ranking.
 */
export type SituationPage = {
  path: string;
  eyebrow: string;
  headline: string;
  intro: string;
  cta: string;
  roles: readonly EnquiryRole[];
  need: EnquiryNeed;
  seo: { title: string; description: string };
  /** The question a customer would type or ask an AI assistant, and the short answer. */
  question: string;
  answer: string;
  problemTitle: string;
  problems: readonly { title: string; body: string }[];
  video: { src: string; label: string; caption: string };
  getsTitle: string;
  gets: readonly string[];
  steps: readonly { step: string; title: string; description: string }[];
  faqs: readonly { question: string; answer: string }[];
  /** What BuildView is not. Shown near the form. */
  note?: string;
  related: { href: string; label: string };
};

export const builderPage: SituationPage = {
  path: "/construction-progress-monitoring",
  eyebrow: "For builders and developers",
  headline: "Know what's happening at your construction site without visiting it.",
  intro:
    "We scan your site in 360°. You open a link and walk the floor from your office, your car or another city.",
  cta: "Book a site demonstration",
  roles: ["builder"],
  need: "progress",
  seo: {
    title: "Construction Progress Monitoring for Builders",
    description:
      "Check construction progress without travelling to every site. Dated 360° site scans, a step-by-step progress tracker and reports for builders in Mumbai, Navi Mumbai and Thane.",
  },
  question: "How can a builder check site progress without visiting every day?",
  answer:
    "Have the site scanned in 360° at a fixed interval and keep every scan by date. You walk each floor from a browser, compare it with the last scan, and check it against what the site team has marked as done. You still visit, but for decisions, not for a basic look.",
  problemTitle: "“Kitna hua?” Ten calls a day, and still no clear picture.",
  problems: [
    {
      title: "Updates come as words",
      body: "Labour to contractor to engineer to you. Nobody lied. A phone call just can't show you a floor.",
    },
    {
      title: "Photos show one corner",
      body: "Forty WhatsApp photos, and you still can't tell which flat or which floor.",
    },
    {
      title: "Delays show up late",
      body: "Blockwork slips by a week on floor 7. You hear about it when plaster is already waiting.",
    },
  ],
  video: {
    src: LIVE_WALKTHROUGH_VIDEOS.site,
    label: "Site in progress",
    caption: "A real floor at blockwork stage, recorded from a BuildView scan.",
  },
  getsTitle: "What you get",
  gets: [
    "360° scans of your site, up to 4 times a month",
    "Every scan kept by date, so you can put two side by side",
    "A tracker with planned dates for each step, slab to finishing",
    "Start and End marked by the site engineer from a phone, with photos",
    "Issues, drawings and documents in the same place",
    "Progress reports you can download and share",
  ],
  steps: [
    { step: "01", title: "Plan", description: "You set the steps and dates for each floor." },
    { step: "02", title: "Update", description: "The site engineer marks Start and End, and adds photos." },
    { step: "03", title: "Scan", description: "Our team visits and scans the floors in 360°." },
    { step: "04", title: "Check", description: "You walk the scan and compare it with what was marked." },
  ],
  faqs: [
    {
      question: "Does my site team need training or equipment?",
      answer:
        "No equipment. Our team does the scanning. Your engineer only taps Start and End on each step and adds photos from a phone.",
    },
    {
      question: "How often do you scan the site?",
      answer: "Usually once a month, and up to 4 times a month if the work is moving fast.",
    },
    {
      question: "Who can see my site?",
      answer: "Only the people you give portal access to or share a link with.",
    },
    {
      question: "Does this replace my engineer's site visits?",
      answer:
        "No. Quality checks and technical inspections still need your engineer on site. BuildView gives you a dated visual record between those visits.",
    },
  ],
  related: { href: "/construction-intelligence", label: "See everything in Construction Intelligence" },
};

export const interiorPage: SituationPage = {
  path: "/360-interior-portfolio",
  eyebrow: "For architects and interior designers",
  headline: "Let your clients experience your designs before visiting the site.",
  intro:
    "Your best homes are finished, handed over and locked. We scan them once, and every new client can walk through.",
  cta: "Request a 360° project demo",
  roles: ["interior-designer", "architect"],
  need: "interior-portfolio",
  seo: {
    title: "360° Portfolio for Interior Designers & Architects",
    description:
      "Turn finished homes and offices into 360° walkthroughs new clients can explore from a link. A real-work portfolio for interior designers and architects.",
  },
  question: "How can an interior designer show finished work to a new client?",
  answer:
    "Scan the finished project in 360° before handover, or with the owner's permission after it. The client opens a link and walks through every room at their own pace, so they see real size, finish and flow, which photos and renders can't give them.",
  problemTitle: "They said yes to the drawing. They said no to the room.",
  problems: [
    {
      title: "Photos show the best corner",
      body: "A client can't tell how big the room is, or how the kitchen meets the living room.",
    },
    {
      title: "Renders look too perfect",
      body: "The client likes it, but still asks: will it really look like this?",
    },
    {
      title: "Finished homes are private",
      body: "You can't take every new client to an old client's house.",
    },
  ],
  video: {
    src: LIVE_WALKTHROUGH_VIDEOS.interior,
    label: "Finished interior",
    caption: "A real finished home, recorded from a BuildView scan.",
  },
  getsTitle: "What you get",
  gets: [
    "A 360° walkthrough of each finished project",
    "One link to send on WhatsApp or add to a proposal",
    "Opens in a browser, with no app for your client to install",
    "Information tags on materials and details",
    "A record of the finished work on the day it was scanned",
    "A portfolio that grows with every handover",
  ],
  steps: [
    { step: "01", title: "Pick a project", description: "Choose a finished home or office, and get the owner's yes." },
    { step: "02", title: "We scan it", description: "Our team visits with a 360° camera." },
    { step: "03", title: "We prepare it", description: "We clean up the walkthrough and add tags." },
    { step: "04", title: "You share it", description: "Send the link before the first meeting." },
  ],
  faqs: [
    {
      question: "Is this a 3D render?",
      answer: "No. It is a scan of a real, finished space. What the client sees is what was built.",
    },
    {
      question: "Does my client need an app?",
      answer: "No. The walkthrough opens in a browser on a phone or computer.",
    },
    {
      question: "Can I show a design that isn't built yet?",
      answer:
        "Not with a scan. We record real spaces. You can show a finished project in a similar style, so the client can judge your work.",
    },
    {
      question: "What about the home owner's privacy?",
      answer:
        "Take the owner's permission before the scan. The link goes only to the people you share it with.",
    },
  ],
  related: { href: "/interior-showcase", label: "See everything in Interior Showcase" },
};

export const pmcPage: SituationPage = {
  path: "/project-visual-documentation",
  eyebrow: "For PMCs and project managers",
  headline: "Every site visit should leave behind a visual record.",
  intro:
    "Work gets covered. Conduits go behind plaster, waterproofing goes under tile. A dated 360° scan keeps what the site looked like that day.",
  cta: "Request a project demo",
  roles: ["pmc"],
  need: "documentation",
  seo: {
    title: "Construction Site Documentation for PMCs",
    description:
      "Keep a dated 360° visual record of every site stage. Site documentation, issue tracking and progress reports for PMCs and project managers.",
  },
  question: "What is the best way to document a construction site visually?",
  answer:
    "Scan each floor in 360° before the work gets covered, store every scan by date, and link issues, drawings and reports to the same project. A 360° scan records the whole room, so you can go back and look at something nobody thought to photograph.",
  problemTitle: "Six months later, someone asks what was behind that wall.",
  problems: [
    {
      title: "The photo wasn't taken",
      body: "You have two hundred photos of the floor. Not the one that was asked for.",
    },
    {
      title: "Records sit everywhere",
      body: "Registers, email, WhatsApp, someone's old phone. Every review starts with a search.",
    },
    {
      title: "Reviews need everyone on site",
      body: "Client, architect and contractor, one date. The decision waits for the visit.",
    },
  ],
  video: {
    src: LIVE_WALKTHROUGH_VIDEOS.site,
    label: "Site in progress",
    caption: "Blockwork stage, before plaster. Recorded from a BuildView scan.",
  },
  getsTitle: "What goes on record",
  gets: [
    "Dated 360° scans, floor by floor",
    "Two scan dates side by side for the same space",
    "Issues logged with photos, and tracked till they close",
    "Drawings and documents, with version history",
    "A project timeline with site photos",
    "Different access for client, consultant and site team",
  ],
  steps: [
    { step: "01", title: "Fix the stages", description: "Agree which stages must be recorded before they are covered." },
    { step: "02", title: "Scan", description: "Our team records those floors in 360°." },
    { step: "03", title: "Log", description: "Your team adds issues, photos and documents." },
    { step: "04", title: "Review", description: "Client, architect and contractor look at the same floor remotely." },
  ],
  faqs: [
    {
      question: "Why 360° scans and not just site photos?",
      answer:
        "A photo shows what someone chose to point at. A 360° scan records the whole space, so you can look around later. Site photos still help for close-up detail, and you can keep both in BuildView.",
    },
    {
      question: "Can a scan be used as proof in a dispute?",
      answer:
        "It gives you a dated visual record to support your discussion. Whether it is accepted as formal evidence depends on your contract and the forum, so check with your legal advisor.",
    },
    {
      question: "Can the client and consultants log in too?",
      answer: "Yes. Each person gets access according to their role on the project.",
    },
  ],
  note: "BuildView supports your site records. It does not replace technical inspection, testing or certification.",
  related: { href: "/services", label: "See all platform features" },
};

export const lenderPage: SituationPage = {
  path: "/construction-loan-monitoring",
  eyebrow: "For banks, HFCs and NBFCs",
  headline: "Get a clearer visual understanding of the projects you finance.",
  intro:
    "Your team reads the site report. With a dated 360° scan next to it, they can also see the floor the report is talking about.",
  cta: "Discuss an institutional pilot",
  roles: ["lender"],
  need: "institutional",
  seo: {
    title: "Visual Site Records for Construction Lenders",
    description:
      "Dated 360° site records that support construction finance reviews for banks, HFCs and NBFCs. Visual information alongside your existing inspection process.",
  },
  question: "How can a lender see construction progress between site inspections?",
  answer:
    "Ask for dated 360° scans of the financed project at agreed stages. Credit and technical teams can walk the site from a browser and compare it with earlier scans before a review. The scans support the lender's own technical, legal and financial checks. They do not replace them.",
  problemTitle: "The file says 60% complete. What does that look like?",
  problems: [
    {
      title: "Reports are text and a few photos",
      body: "The person approving the next step has often never seen the site.",
    },
    {
      title: "Projects are spread out",
      body: "Many sites, many cities, and a limited number of visits.",
    },
    {
      title: "Earlier stages are gone",
      body: "Once a floor is finished, you can't go back and see how it looked at the last review.",
    },
  ],
  video: {
    src: LIVE_WALKTHROUGH_VIDEOS.site,
    label: "Site in progress",
    caption: "How a site under construction looks in a BuildView scan.",
  },
  getsTitle: "What a pilot can include",
  gets: [
    "360° scans of selected projects at agreed stages",
    "Each scan kept with its date",
    "Earlier and current scans side by side",
    "Browser access for the reviewers you name",
    "Site photos and documents with the project",
    "A progress report for each project",
  ],
  steps: [
    { step: "01", title: "Pick", description: "Choose one or two projects, with the developer's consent." },
    { step: "02", title: "Agree", description: "Fix the stages, the reviewers and what a useful result looks like." },
    { step: "03", title: "Scan", description: "Our team records the site at each agreed stage." },
    { step: "04", title: "Review", description: "Your team uses the scans in its normal review, then decides." },
  ],
  faqs: [
    {
      question: "Does BuildView replace our technical valuer or site inspection?",
      answer:
        "No. BuildView gives visual information and documentation. Valuation, technical, legal and financial checks stay with your appointed professionals.",
    },
    {
      question: "Does BuildView certify the percentage of work completed?",
      answer:
        "No. We record what the site looked like on a date. Your engineer or valuer decides the percentage.",
    },
    {
      question: "Who needs to agree before a scan?",
      answer:
        "The developer or site owner must allow access and agree to who can view the scans. We settle this before the pilot starts.",
    },
  ],
  note: "BuildView provides visual information and documentation support only. It is not a valuation, technical audit, legal opinion or lending recommendation.",
  related: { href: "/construction-intelligence", label: "See how site scanning works" },
};

export const situationPages = [builderPage, interiorPage, pmcPage, lenderPage] as const;
