import { analysisRequestLimits, type ProfileDraft } from "../lib/career-profile";

export function CareerProfileForm({
  draft,
  onChange,
  error,
}: {
  draft: ProfileDraft;
  onChange: (draft: ProfileDraft) => void;
  error?: string;
}) {
  const limits = analysisRequestLimits;
  return (
    <form className="panel profile" aria-labelledby="profile-title" aria-describedby="profile-disclosure"
      autoComplete="off" onSubmit={(event) => event.preventDefault()}>
      <h2 id="profile-title">Temporary career profile</h2>
      <p id="profile-disclosure" className="muted">
        Your entries stay in this page until you reload or leave. ATLAS sends your profile to Groq when you choose Analyze relevance.
      </p>
      <div className="profile-grid">
        <label>
          Career interests (required)
          <input value={draft.careerInterests} required maxLength={limits.careerInterests}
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
        Your career profile is used to personalize opportunity analysis. Select <strong>Analyze relevance</strong> on any listing below to see how it matches your interests and skills.
      </p>
      <p id="profile-status" className="profile-status" role="status">{error}</p>
    </form>
  );
}
