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
  return <><p>{evidence.status === "rolling" ? "Rolling applications" : date ? (date < new Date().toISOString().slice(0, 10) ? "Past deadline · " : "Published deadline · ") + date : "Published deadline · Date not normalized"}</p><blockquote>{evidence.supportingText}</blockquote></>;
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
  const qualifications = new Map<string, {
    requirement: string;
    jobExcerpt: string;
    gap?: (typeof analysis.potentialGaps)[number];
    match?: (typeof analysis.matchingSkillsAndExperience)[number];
  }>();
  for (const item of analysis.qualificationRequirements) {
    qualifications.set(item.jobExcerpt, item);
  }
  for (const gap of analysis.potentialGaps) {
    qualifications.set(gap.jobExcerpt, { ...(qualifications.get(gap.jobExcerpt) ?? gap), gap });
  }
  for (const match of analysis.matchingSkillsAndExperience) {
    const qualification = qualifications.get(match.jobExcerpt);
    if (qualification) qualifications.set(match.jobExcerpt, { ...qualification, match });
  }
  const otherMatches = analysis.matchingSkillsAndExperience.filter(match => !qualifications.has(match.jobExcerpt));
  return (
    <div className="analysis-result">
      <h4>Opportunity analysis</h4>
      <p className="muted">AI-assisted interpretation of your submitted profile. Refer to the original listing for authoritative requirements.</p>
      <section className="analysis-alignment">
        <h5>Career alignment</h5>
        <p>{analysis.careerAlignmentExplanation}</p>
      </section>
      <h5>Qualification assessment</h5>
      {qualifications.size ? (
        <div className="assessment-list">
          {[...qualifications.values()].map(({ requirement, jobExcerpt, gap, match }) => {
            const status = gap && match ? "Conflicting assessment · review evidence" :
              gap?.status === "not-mentioned" ? "Not established by your profile" :
              gap?.status === "does-not-match" ? "Potential mismatch" :
              match ? "Supported match" : "Not assessed";
            return (
              <div className="assessment-item" key={jobExcerpt}>
                <strong>{requirement}</strong>
                <span className={match && !gap ? "assessment-status supported" : "assessment-status"}>{status}</span>
                <details className="assessment-evidence">
                  <summary>View evidence</summary>
                  <Excerpt label="Listing excerpt" text={jobExcerpt} />
                  {match && <Excerpt label="Profile excerpt" text={match.profileExcerpt} />}
                  {gap?.profileExcerpt && gap.profileExcerpt !== match?.profileExcerpt && <Excerpt label="Profile excerpt" text={gap.profileExcerpt} />}
                </details>
              </div>
            );
          })}
        </div>
      ) : <p>No explicit qualifications identified in this analysis.</p>}
      <h5>Other demonstrated strengths</h5>
      {otherMatches.length ? (
        <div className="assessment-list">
          {otherMatches.map((match, index) => (
            <div className="assessment-item" key={index}>
              <strong>{match.item}</strong>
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
