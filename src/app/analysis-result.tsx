import { deadlineDate } from "../lib/deadline";
import type { AvailabilityVerification, DeadlineEvidence, OpportunityAnalysisResponse } from "../lib/types";

export function ApplicationPageEvidence({ check }: { check: AvailabilityVerification }) {
  const messages = {
    reachable: "Application page reachable at time of check.",
    unavailable: "Application page returned a missing or removed response.",
    inconclusive: "Application page availability could not be determined.",
  };
  return (
    <>
      {messages[check.status]} Checked{" "}
      <time dateTime={check.checkedAt}>{new Date(check.checkedAt).toLocaleString()}</time>
      {check.httpStatus !== undefined && <> (HTTP {check.httpStatus})</>}.
    </>
  );
}

export function ApplicationDeadline({ evidence }: { evidence: DeadlineEvidence }) {
  const date = deadlineDate(evidence);
  if (evidence.status === "not-detected") return <p>Unknown · No deadline evidence detected in the listing.</p>;
  const prefix = evidence.status === "priority" ? "Priority consideration" :
    evidence.status === "conditional" ? "Conditional deadline (may close early)" :
    evidence.status === "rolling" ? "Rolling applications" :
    evidence.status === "open-until-filled" ? "Open until filled" : "Application deadline";
  const greenhouseTimestamp = evidence.supportingText?.startsWith("Greenhouse application_deadline (UTC): ") ?? false;
  const detail = date ? (date < new Date().toISOString().slice(0, 10) ? " · Past · " : " · ") + date + (greenhouseTimestamp ? " (UTC date)" : "") :
    evidence.status === "explicit" || evidence.status === "priority" || evidence.status === "conditional" ? " · Date not fully specified" : "";
  return <><p>{prefix + detail}</p><blockquote>{evidence.supportingText}</blockquote>{greenhouseTimestamp && <p className="muted">This is a source-published UTC closing instant. The employer may display a different local calendar date or close applications earlier.</p>}</>;
}

function displayLabel(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function Excerpt({ label, text }: { label: string; text: string }) {
  return (
    <div className="analysis-excerpt">
      <span className="muted">{label}</span>
      <blockquote>{text}</blockquote>
    </div>
  );
}

export function AnalysisResult({ result }: { result: OpportunityAnalysisResponse }) {
  const { analysis, deadlineEvidence, availabilityVerification } = result;
  const statusLabels = {
    supported: "Supported match",
    partial: "Partially supported",
    unknown: "Not established by your profile",
    "potential-mismatch": "Potential mismatch",
  } as const;
  const classificationLabels = {
    required: "Required",
    preferred: "Preferred",
    unspecified: "Requirement not classified",
  } as const;
  return (
    <div className="analysis-result">
      <h4>Opportunity analysis</h4>
      <p className="muted">AI-assisted interpretation of your submitted profile. Refer to the original listing for authoritative requirements.</p>
      <section className="analysis-alignment">
        <h5>Career alignment</h5>
        <p>{analysis.careerAlignmentExplanation}</p>
      </section>
      <h5>Qualification assessment</h5>
      {analysis.qualificationAssessments.length ? (
        <div className="assessment-list">
          {analysis.qualificationAssessments.map(({ requirement, classification, status, explanation, jobExcerpt, profileExcerpt }) => (
            <div className="assessment-item" key={jobExcerpt}>
              <strong>{displayLabel(requirement)}</strong>
              <span className={status === "supported" ? "assessment-status supported" : "assessment-status"}>
                {classificationLabels[classification]} · {statusLabels[status]}
              </span>
              <p>{explanation}</p>
              <details className="assessment-evidence">
                <summary>View evidence</summary>
                <Excerpt label="Listing excerpt" text={jobExcerpt} />
                {profileExcerpt && <Excerpt label="Profile excerpt" text={profileExcerpt} />}
              </details>
            </div>
          ))}
        </div>
      ) : <p>No explicit qualifications identified in this analysis.</p>}
      <h5>Other demonstrated strengths</h5>
      {analysis.otherDemonstratedStrengths.length ? (
        <div className="assessment-list">
          {analysis.otherDemonstratedStrengths.map((match, index) => (
            <div className="assessment-item" key={index}>
              <strong>{displayLabel(match.item)}</strong>
              <details className="assessment-evidence">
                <summary>View evidence</summary>
                <Excerpt label="Profile excerpt" text={match.profileExcerpt} />
                <Excerpt label="Listing excerpt" text={match.jobExcerpt} />
              </details>
            </div>
          ))}
        </div>
      ) : <p>No additional supported matches identified.</p>}
      {analysis.importantUncertainties.length > 0 && <>
        <h5>Points to clarify</h5>
        <ul>{analysis.importantUncertainties.map((item, index) => <li key={index}>{item}</li>)}</ul>
      </>}
      <h4>Independent application evidence</h4>
      <div className="evidence">
        <div>
          <h5>Application deadline</h5>
          <ApplicationDeadline evidence={deadlineEvidence} />
        </div>
        <div>
          <h5>Application page</h5>
          <p><ApplicationPageEvidence check={availabilityVerification} /></p>
          <p className="muted">Page checks confirm reachability, not whether hiring is ongoing.</p>
        </div>
      </div>
    </div>
  );
}
