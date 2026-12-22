/** Choices for the short enquiry form. Shared by the form, its validation and the email. */
export const ENQUIRY_ROLES = {
  builder: "Builder / Developer",
  pmc: "PMC / Project manager",
  architect: "Architect",
  "interior-designer": "Interior designer",
  lender: "Bank / NBFC / HFC",
  other: "Other",
} as const;

export const ENQUIRY_NEEDS = {
  progress: "Construction progress monitoring",
  walkthrough: "360° walkthrough",
  "interior-portfolio": "Interior portfolio",
  documentation: "Project documentation",
  institutional: "Institutional project monitoring",
  other: "Something else",
} as const;

export const ENQUIRY_SIZES = {
  "under-5k": "Below 5,000 sq. ft.",
  "5k-10k": "5,000–10,000 sq. ft.",
  "10k-50k": "10,000–50,000 sq. ft.",
  "over-50k": "Above 50,000 sq. ft.",
  multiple: "Multiple projects",
} as const;

export type EnquiryRole = keyof typeof ENQUIRY_ROLES;
export type EnquiryNeed = keyof typeof ENQUIRY_NEEDS;

/** Existing `/contact?interest=…` links keep working and pre-select a need. */
export const NEED_FROM_INTEREST: Record<string, EnquiryNeed> = {
  construction: "progress",
  quote: "progress",
  "real-estate": "walkthrough",
  matterport: "walkthrough",
  interior: "interior-portfolio",
  enterprise: "institutional",
  partnership: "other",
  support: "other",
  other: "other",
};
