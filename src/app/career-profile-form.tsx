import { analysisRequestLimits, type ProfileDraft } from "../lib/career-profile";
import { ResumeImport } from "./resume-import";

export function CareerProfileForm({
  draft,
  onChange,
  error,
  mode,
  message,
  permanent,
  onRetry,
  onDelete,
  resumeOpen,
  onResumeOpenChange,
}: {
  draft: ProfileDraft;
  onChange: (draft: ProfileDraft) => void;
  error?: string;
  mode: "loading" | "temporary" | "ready" | "saving" | "saved" | "error" | "deleting";
  message: string;
  permanent: boolean;
  onRetry: () => void;
  onDelete: () => void;
  resumeOpen?: boolean;
  onResumeOpenChange?: (open: boolean) => void;
}) {
  const limits = analysisRequestLimits;
  return (
    <form className="panel profile" aria-labelledby="profile-title" aria-describedby="profile-disclosure"
      autoComplete="off" onSubmit={(event) => event.preventDefault()}>
      <fieldset disabled={mode === "loading" || mode === "deleting" || (mode === "error" && !permanent)} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <h2 id="profile-title">{permanent ? "Your career profile" : "Career profile"}</h2>
      <p id="profile-disclosure" className="muted">
        {permanent
          ? "Signed-in profiles save automatically to your account and are available on other devices. ATLAS sends your profile to Groq only when you choose Analyze relevance."
          : "When signed out, entries stay in this page until you reload or leave. Sign in to keep a permanent profile. ATLAS sends your profile to Groq only when you choose Analyze relevance."}
      </p>
      <p className="profile-personalization">Results are automatically tailored to your profile across all filters. Matching terms are not confirmed qualifications.</p>
      <ResumeImport draft={draft} onApply={onChange} controlledOpen={resumeOpen} onOpenChange={onResumeOpenChange} disabled={mode === "saving" || mode === "deleting" || mode === "loading" || mode === "error"} />
      <div className="profile-grid">
        <label>
          Career interests (optional)
          <input value={draft.careerInterests} maxLength={limits.careerInterests}
            onChange={(event) => onChange({ ...draft, careerInterests: event.target.value })} />
        </label>
        <label>
          Skills (comma-separated)
          <input value={draft.skills} aria-describedby="skill-limits"
            onChange={(event) => onChange({ ...draft, skills: event.target.value })} />
        </label>
        <label>
          Experience (optional)
          <textarea rows={2} value={draft.experience} maxLength={limits.experience}
            onChange={(event) => onChange({ ...draft, experience: event.target.value })} />
        </label>
        <label>
          Education (optional)
          <textarea rows={2} value={draft.education} maxLength={limits.education}
            onChange={(event) => onChange({ ...draft, education: event.target.value })} />
        </label>
      </div>
      <p id="skill-limits" className="muted">Up to {limits.skillCount} skills, {limits.skillLength} characters per skill.</p>
      <p className="profile-guidance">
        Fill in any profile field to use <strong>Analyze relevance</strong> for a detailed AI assessment.
      </p>
      </fieldset>
      <p id="profile-status" className="profile-status" role="status" aria-live="polite">
        {mode === "loading" ? "Loading account profile…" :
          mode === "saving" ? "Saving profile…" :
          mode === "saved" ? "Profile saved." :
          mode === "deleting" ? "Deleting profile…" :
          mode === "temporary" ? "Temporary profile — not saved to your account." :
          mode === "error" ? message : message || (permanent ? "Changes save automatically." : "")}
        {error && <span> {error}</span>}
      </p>
      {mode === "error" && <button className="secondary" type="button" onClick={onRetry}>{permanent ? "Retry save" : "Retry loading"}</button>}
      {permanent && mode !== "deleting" && <button className="secondary" type="button" disabled={mode === "saving"} onClick={onDelete}>Clear profile</button>}
    </form>
  );
}
