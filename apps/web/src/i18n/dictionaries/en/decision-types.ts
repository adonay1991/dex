// The six kinds a decision can be (contract §3). Like `status`, this is the archive's own
// vocabulary rather than one screen's labels: the timeline, the record, the canvas and the
// triage queue all say these words, so they live in a shared namespace and are written once.

export const decisionTypes = {
  architecture: "Architecture",
  product: "Product",
  agreement: "Agreement",
  workaround: "Workaround",
  process: "Process",
  other: "Other",
};
