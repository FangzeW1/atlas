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
  return (
    <div className="analysis-result">
      <h4>AI interpretation</h4>
      <p className="muted">Based on the profile submitted for this analysis. AI interpretations can be mistaken.</p>
      <h5>Career alignment</h5>
      <p>{analysis.careerAlignmentExplanation}</p>

      <h5>Matching skills and experience</h5>
      {analysis.matchingSkillsAndExperience.length ? (
        <ul>
          {analysis.matchingSkillsAndExperience.map((match, index) => (
            <li key={index}>
              <strong>{match.item}</strong>
              <Excerpt label="Profile excerpt" text={match.profileExcerpt} />
              <Excerpt label="Listing excerpt" text={match.jobExcerpt} />
            </li>
          ))}
        </ul>
      ) : <p>No matches identified in this analysis.</p>}

      <h5>Qualification requirements</h5>
      {analysis.qualificationRequirements.length ? (
        <ul>
          {analysis.qualificationRequirements.map((qualification, index) => (
            <li key={index}>
              <strong>{qualification.requirement}</strong>
              <Excerpt label="Listing excerpt" text={qualification.jobExcerpt} />
            </li>
          ))}
        </ul>
      ) : <p>No qualification requirements identified in this analysis.</p>}

      <h5>Potential gaps</h5>
      {analysis.potentialGaps.length ? (
        <ul>
          {analysis.potentialGaps.map((gap, index) => (
            <li key={index}>
              <strong>{gap.requirement}</strong>
              <p>{gap.status === "not-mentioned" ? "Not mentioned in the submitted profile." : "Potential mismatch with the submitted profile."}</p>
              <Excerpt label="Listing excerpt" text={gap.jobExcerpt} />
              {gap.profileExcerpt !== null && <Excerpt label="Profile excerpt" text={gap.profileExcerpt} />}
            </li>
          ))}
        </ul>
      ) : <p>No gaps identified in this analysis.</p>}

      <h5>Uncertainties</h5>
      {analysis.importantUncertainties.length ? (
        <ul>{analysis.importantUncertainties.map((item, index) => <li key={index}>{item}</li>)}</ul>
      ) : <p>No uncertainties reported in this analysis.</p>}

      <h5>Supporting excerpts</h5>
      {analysis.supportingExcerpts.length ? (
        <ul>{analysis.supportingExcerpts.map((text, index) => <li key={index}><blockquote>{text}</blockquote></li>)}</ul>
      ) : <p>No additional excerpts returned.</p>}

      <h4>Independent evidence from this request</h4>
      <div className="evidence">
        <div>
          <h5>Application deadline</h5>
          <ApplicationDeadline evidence={deadlineEvidence} />
        </div>
        <div>
          <h5>Application page</h5>
          <p><ApplicationPageEvidence check={availabilityVerification} /></p>
          <p className="muted">Hiring status is unknown.</p>
        </div>
      </div>
    </div>
  );
}
