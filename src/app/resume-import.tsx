"use client";

import { useRef, useState } from "react";
import { analysisRequestLimits, type ProfileDraft } from "../lib/career-profile";
import type { ResumeExtraction } from "../lib/resume-import";

function suggestedDraft(extraction: ResumeExtraction): ProfileDraft {
  return {
    skills: extraction.skills.map((item) => item.value).join(", "),
    education: extraction.education.map((item) => item.value).join("\n"),
    experience: extraction.experience.map((item) => item.value).join("\n"),
    careerInterests: extraction.careerInterests.map((item) => item.value).join(", "),
  };
}

const errors: Record<string, string> = {
  invalid_origin: "The request could not be verified. Reload the page.",
  invalid_file: "Choose an unencrypted, text-based PDF or DOCX resume.",
  encrypted_pdf: "Password-protected PDFs are not supported.",
  pdf_extraction_failed: "Could not read text from this PDF. Try exporting it as a new PDF or paste the resume text.",
  file_too_complex: "This file is too complex to process safely.",
  no_readable_text: "No readable text was found. Scanned PDFs need OCR, which ATLAS does not support.",
  text_too_long: "The resume text exceeds 14,000 characters. Shorten it and retry.",
  request_too_large: "The resume file is too large. Maximum size: 1.5 MB.",
  invalid_request: "Enter resume text or choose a PDF/DOCX file.",
  rate_limited: "Too many AI requests. Try again shortly.",
  analysis_busy: "AI analysis is busy. Try again shortly.",
  analysis_unavailable: "AI import is unavailable right now.",
  analysis_provider_error: "The AI service could not process the resume.",
  analysis_timed_out: "Resume extraction timed out. Try again.",
  invalid_analysis_response: "The extraction did not pass evidence validation. Try again or enter details manually.",
};

export function ResumeImport({ draft, onApply, disabled }: {
  draft: ProfileDraft;
  onApply: (next: ProfileDraft) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [pasted, setPasted] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [basic, setBasic] = useState(false);
  const [extraction, setExtraction] = useState<ResumeExtraction | null>(null);
  const [review, setReview] = useState<ProfileDraft | null>(null);
  const [includeInterests, setIncludeInterests] = useState(false);
  const [replace, setReplace] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function importResume() {
    if (busy || disabled || !consent || (!file && pasted.trim().length < 60)) return;
    setBusy(true);
    setError("");
    setExtraction(null);
    setReview(null);
    try {
      let body: BodyInit;
      const headers: Record<string, string> = {};
      if (file) {
        const form = new FormData();
        form.append("file", file);
        body = form;
      } else {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify({ text: pasted });
      }
      const response = await fetch("/api/resume-import", {
        method: "POST", headers, body, cache: "no-store", signal: AbortSignal.timeout(40_000),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(errors[data.error] ?? "Could not import the resume.");
      if (!data.extraction || !Array.isArray(data.extraction.skills) ||
          !Array.isArray(data.extraction.careerInterests)) throw new Error("Unexpected extraction response.");
      const suggestion = suggestedDraft(data.extraction as ResumeExtraction);
      setBasic(data.method === "basic");
      setExtraction(data.extraction);
      setReview({ ...suggestion, careerInterests: "" });
      setIncludeInterests(false);
      setPasted("");
      setFile(null);
      if (input.current) input.current.value = "";
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Resume import failed.");
    } finally {
      setBusy(false);
    }
  }
  function apply() {
    if (!review) return;
    const proposed = { ...review, careerInterests: includeInterests ? review.careerInterests : "" };
    const next: ProfileDraft = { ...draft };
    for (const key of Object.keys(next) as (keyof ProfileDraft)[]) {
      if (proposed[key].trim() && (replace || !draft[key].trim())) next[key] = proposed[key].trim();
    }
    // Keep current interests even when replacement is chosen if suggestions were not confirmed.
    if (!includeInterests) next.careerInterests = draft.careerInterests;
    onApply(next);
    setReview(null);
    setExtraction(null);
    setOpen(false);
    setReplace(false);
  }

  return (
    <section className="resume-import" aria-label="Import resume">
      <button type="button" className="secondary" aria-expanded={open} onClick={() => setOpen(!open)} disabled={disabled}>
        {open ? "Hide resume import" : "Import resume (PDF, DOCX or text)"}
      </button>
      {open && <div className="resume-import-body">
        <p className="muted">Save typing by extracting skills, education and experience. You review everything before applying it to your career profile. Manual entry remains available.</p>
        {!review && <>
          <label>Choose resume file (PDF or DOCX, max 1.5 MB)
            <input ref={input} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              disabled={busy} onChange={(event) => { const chosen = event.target.files?.[0] ?? null; setFile(chosen); if (chosen) setPasted(""); setError(""); }} />
          </label>
          {file && <button type="button" className="secondary" disabled={busy} onClick={() => { setFile(null); if (input.current) input.current.value = ""; setError(""); }}>Remove selected file</button>}
          <p className="muted">Or paste resume text instead:</p>
          <textarea aria-label="Pasted resume text" rows={4} maxLength={14_000} value={pasted}
            disabled={busy} onChange={(event) => { setPasted(event.target.value); setError(""); if (event.target.value.trim()) { setFile(null); if (input.current) input.current.value = ""; } }} />
          <label className="resume-consent">
            <input type="checkbox" checked={consent} disabled={busy} onChange={(event) => setConsent(event.target.checked)} />
            I agree to send redacted resume text to Groq for one-time AI extraction.
          </label>
          <p className="muted">ATLAS removes common contact details before sending text to Groq, but redaction may be incomplete. Remove sensitive information before importing. Resume files and raw text are not saved; only profile fields you explicitly apply may be saved if signed in. No OCR.</p>
          <button className="primary" type="button" aria-busy={busy} disabled={busy || disabled || !consent || (!file && pasted.trim().length < 60)}
            onClick={() => void importResume()}>{busy ? "Extracting…" : "Extract resume details"}</button>
        </>}
        {review && extraction && <>
          <h3>Review extracted details</h3>
          {basic && <p className="muted" role="status">AI extraction was unavailable. Basic text extraction found these details; review and add anything missing before applying.</p>}
          <p className="muted">Edit the suggestions and review the quoted resume evidence. Nothing changes in your existing profile until you select Apply.</p>
          <div className="resume-review">
            {(["skills", "education", "experience"] as const).map((key) =>
              <label key={key}>{key[0].toUpperCase() + key.slice(1)}
                <textarea rows={key === "skills" ? 2 : 3} value={review[key]}
                  maxLength={key === "skills" ? 3_500 : analysisRequestLimits[key]}
                  onChange={(event) => setReview({ ...review, [key]: event.target.value })} />
                <span className="muted">Evidence: {extraction[key].map((i) => "“" + i.quote + "”").join(" · ") || "None found"}</span>
              </label>)}
            <label className="resume-consent">
              <input type="checkbox" checked={includeInterests} onChange={(event) => {
                setIncludeInterests(event.target.checked);
                if (event.target.checked && !review.careerInterests) setReview({ ...review, careerInterests: suggestedDraft(extraction).careerInterests });
              }} />
              Review and include inferred career interests (optional; suggestions, not resume facts)
            </label>
            {includeInterests && <label>Suggested career interests
              <input value={review.careerInterests} maxLength={analysisRequestLimits.careerInterests}
                onChange={(event) => setReview({ ...review, careerInterests: event.target.value })} />
              <span className="muted">Evidence: {extraction.careerInterests.map((i) => "“" + i.quote + "”").join(" · ") || "None found"}</span>
            </label>}
            <label className="resume-consent">
              <input type="checkbox" checked={replace} onChange={(event) => setReplace(event.target.checked)} />
              Replace existing nonempty career-profile fields (default: fill empty fields only)
            </label>
          </div>
          <div className="actions">
            <button className="primary" type="button" disabled={disabled} onClick={apply}>Apply reviewed details</button>
            <button className="secondary" type="button" onClick={() => { setReview(null); setExtraction(null); }}>Discard suggestions</button>
          </div>
        </>}
        {error && <p className="profile-status" role="alert">{error}</p>}
      </div>}
    </section>
  );
}
