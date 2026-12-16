"use client";

import { useEffect, useRef, useState } from "react";
import type { ProfileDraft } from "../lib/career-profile";
import type { ResumeExtraction } from "../lib/resume-import";
import { mergeResumeProfile } from "../lib/resume-profile";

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

export function ResumeImport({ draft, onApply, disabled, controlledOpen, onOpenChange }: {
  draft: ProfileDraft;
  onApply: (next: ProfileDraft) => void;
  disabled: boolean;
  controlledOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  function setOpen(next: boolean) { if (onOpenChange) onOpenChange(next); else setLocalOpen(next); }
  const [file, setFile] = useState<File | null>(null);
  const [pasted, setPasted] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [replace, setReplace] = useState(false);
  const [undo, setUndo] = useState<{ before: ProfileDraft; after: ProfileDraft } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef({ draft, disabled, onApply });
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => { latest.current = { draft, disabled, onApply }; }, [draft, disabled, onApply]);
  useEffect(() => () => inFlight.current?.abort(), []);

  async function importResume() {
    if (inFlight.current || disabled || !consent || (!file && pasted.trim().length < 60)) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    setError("");
    setNotice("");
    setUndo(null);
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
        method: "POST", headers, body, cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(40_000)]),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(errors[data.error] ?? "Could not import the resume.");
      if (!data.extraction || !["skills", "education", "experience", "careerInterests"].every(key => Array.isArray(data.extraction[key]))) throw new Error("Unexpected extraction response.");
      if (controller.signal.aborted) return;
      // Never apply a response to a profile changed or switched during the request.
      if (latest.current.draft !== draft || latest.current.disabled) throw new Error("Your profile changed during import. Please try again.");
      const next = mergeResumeProfile(draft, data.extraction as ResumeExtraction, replace);
      if (JSON.stringify(next) === JSON.stringify(draft)) {
        setNotice("No new details were added. Edit your profile directly or re-import with replacement selected.");
      } else {
        latest.current.onApply(next);
        setUndo({ before: draft, after: next });
        setNotice(data.method === "basic" ? "Resume imported using basic extraction. Check the fields below for missing details." : "Resume imported. Results are now tailored to your updated profile.");
      }
      setPasted("");
      setFile(null);
      setConsent(false);
      setReplace(false);
      setOpen(false);
      if (input.current) input.current.value = "";
    } catch (caught) {
      if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Resume import failed.");
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const canUndo = undo && JSON.stringify(draft) === JSON.stringify(undo.after);

  return (
    <section className="resume-import" aria-label="Import resume">
      <button id="resume-import-toggle" type="button" className="secondary" aria-expanded={open} onClick={() => setOpen(!open)} disabled={disabled || busy}>
        {open ? "Hide resume import" : "Import resume (PDF, DOCX or text)"}
      </button>
      {notice && <p className="resume-import-notice" role="status">{notice}</p>}
      {undo && canUndo && <button type="button" className="secondary" disabled={disabled || busy} onClick={() => { onApply(undo.before); setUndo(null); setNotice("Resume import undone."); }}>Undo import</button>}
      {open && <div className="resume-import-body">
        <p className="muted">Import a resume to fill your skills, education and experience automatically. You can edit or undo the imported details.</p>
        <label>Choose resume file (PDF or DOCX, max 1.5 MB)
          <input ref={input} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            disabled={busy} onChange={(event) => { const chosen = event.target.files?.[0] ?? null; setFile(chosen); if (chosen) setPasted(""); setError(""); }} />
        </label>
        {file && <button type="button" className="secondary" disabled={busy} onClick={() => { setFile(null); if (input.current) input.current.value = ""; setError(""); }}>Remove selected file</button>}
        <textarea aria-label="Pasted resume text" placeholder="Or paste resume text" rows={4} maxLength={14_000} value={pasted}
          disabled={busy} onChange={(event) => { setPasted(event.target.value); setError(""); if (event.target.value.trim()) { setFile(null); if (input.current) input.current.value = ""; } }} />
        {(draft.skills.trim() || draft.education.trim() || draft.experience.trim()) && <label className="resume-consent">
          <input type="checkbox" checked={replace} disabled={busy} onChange={event => setReplace(event.target.checked)} />
          Replace existing skills, education and experience where new details are found. Otherwise, add new skills and fill empty fields only.
        </label>}
        <label className="resume-consent">
          <input type="checkbox" checked={consent} disabled={busy} onChange={(event) => setConsent(event.target.checked)} />
          I agree to send redacted resume text to Groq for one-time AI extraction and automatically fill my profile.
        </label>
        <p className="muted">Common contact details are removed, but redaction may be incomplete. Remove sensitive information before importing. Resume files and raw text are not saved. Imported profile fields save automatically if signed in. No OCR.</p>
        <button className="primary" type="button" aria-busy={busy} disabled={busy || disabled || !consent || (!file && pasted.trim().length < 60)}
          onClick={() => void importResume()}>{busy ? "Importing…" : "Import and personalize results"}</button>
        {error && <p className="profile-status" role="alert">{error}</p>}
      </div>}
    </section>
  );
}
