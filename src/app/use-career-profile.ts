"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getUser, isSignInRequired, watchSession } from "./account/session";
import { analysisRequestLimits, type ProfileDraft } from "@/lib/career-profile";

export const emptyCareerDraft: ProfileDraft = {
  careerInterests: "", skills: "", experience: "", education: "",
};

type Snapshot = { userId: string; draft: ProfileDraft | null; version: string | null };
type Mode = "loading" | "temporary" | "ready" | "saving" | "saved" | "error" | "deleting";
type Active = {
  userId: string;
  version: string | null;
  draft: ProfileDraft;
  modified: number;
  persisted: number;
  generation: number;
  deleting: boolean;
};

function validDraft(value: unknown): value is ProfileDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const d = value as Partial<Record<keyof ProfileDraft, unknown>>;
  return typeof d.careerInterests === "string" && d.careerInterests.length <= analysisRequestLimits.careerInterests &&
    typeof d.skills === "string" && d.skills.length <= analysisRequestLimits.skillCount * (analysisRequestLimits.skillLength + 2) &&
    typeof d.education === "string" && d.education.length <= analysisRequestLimits.education &&
    typeof d.experience === "string" && d.experience.length <= analysisRequestLimits.experience;
}

async function fetchProfile(signal: AbortSignal): Promise<Snapshot | "signed-out"> {
  const response = await fetch("/api/career-profile", { cache: "no-store", signal });
  if (await isSignInRequired(response)) return "signed-out";
  if (!response.ok) throw new Error("Could not load your career profile.");
  const data: Snapshot = await response.json();
  if (typeof data.userId !== "string" || (data.version !== null && typeof data.version !== "string") ||
    (data.draft !== null && !validDraft(data.draft))) throw new Error("Invalid saved career profile.");
  return data;
}

function validForSaving(draft: ProfileDraft) {
  const skills = draft.skills.split(",").map((skill) => skill.trim()).filter(Boolean);
  return draft.careerInterests.length <= analysisRequestLimits.careerInterests &&
    draft.experience.length <= analysisRequestLimits.experience &&
    draft.education.length <= analysisRequestLimits.education &&
    skills.length <= analysisRequestLimits.skillCount &&
    skills.every((skill) => skill.length <= analysisRequestLimits.skillLength);
}

/** Account drafts are deliberately never written to browser storage. */
export function useCareerProfile() {
  const [draft, setDraft] = useState<ProfileDraft>(emptyCareerDraft);
  const [mode, setMode] = useState<Mode>("loading");
  const [message, setMessage] = useState("");
  const [permanent, setPermanent] = useState(false);
  const active = useRef<Active | null>(null);
  const read = useRef<AbortController | null>(null);
  const writing = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);
  const mounted = useRef(false);
  const flush = useRef<() => Promise<void>>(async () => {});
  const failed = useRef(false);
  const temporary = useRef(false);
  const paused = useRef(false);

  const cancel = useCallback(() => {
    generation.current++;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    read.current?.abort();
    writing.current?.abort();
    read.current = null;
    writing.current = null;
    active.current = null;
    failed.current = false;
    paused.current = false;
  }, []);

  const reload = useCallback(async () => {
    const previous = active.current;
    const controller = new AbortController();
    let profileController: AbortController | null = null;
    read.current?.abort();
    read.current = controller;
    const sequence = generation.current;
    if (!previous && !temporary.current) {
      setMode("loading");
      setMessage("");
    }
    try {
      const user = await getUser(controller.signal);
      if (controller.signal.aborted || generation.current !== sequence) return;
      if (previous && user?.id === previous.userId) {
        if (paused.current) {
          paused.current = false;
          setMode("ready");
          setMessage("");
          if (previous.modified !== previous.persisted) {
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void flush.current(), 1_000);
          }
        }
        return;
      }
      // Rechecking a signed-out visitor must not erase their in-memory draft.
      if (!user && temporary.current && !previous) {
        setMode("temporary");
        return;
      }
      // On sign-out or account switching, invalidate all pending writes and drafts.
      cancel();
      if (!mounted.current) return;
      temporary.current = !user;
      setDraft(emptyCareerDraft);
      setPermanent(false);
      if (!user) {
        setMode("temporary");
        setMessage("");
        return;
      }
      const nextController = new AbortController();
      profileController = nextController;
      read.current = nextController;
      const nextGeneration = generation.current;
      setMode("loading");
      setMessage("");
      const loaded = await fetchProfile(nextController.signal);
      if (nextController.signal.aborted || generation.current !== nextGeneration) return;
      if (loaded === "signed-out") {
        temporary.current = true;
        setMode("temporary");
        return;
      }
      if (loaded.userId !== user.id) throw new Error("Your account changed while loading your profile.");
      const next = loaded.draft ?? emptyCareerDraft;
      active.current = {
        userId: user.id, version: loaded.version, draft: next,
        modified: 0, persisted: 0, generation: nextGeneration, deleting: false,
      };
      setPermanent(true);
      setDraft(next);
      setMode("ready");
    } catch {
      if ((profileController ? profileController.signal.aborted : controller.signal.aborted) || !mounted.current) return;
      if (previous && active.current === previous) {
        paused.current = true;
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        writing.current?.abort();
        writing.current = null;
        setMode("error");
        setMessage("Could not confirm your account. Editing is paused until retry.");
        return;
      }
      setMode("error");
      setMessage("Could not load your account profile. Retry loading.");
    }
  }, [cancel]);

  const save = useCallback(async () => {
    const record = active.current;
    if (!record || record.deleting || paused.current || record.modified === record.persisted || writing.current) return;
    failed.current = false;
    if (!validForSaving(record.draft)) {
      setMode("error");
      setMessage("Check the profile field limits before saving.");
      return;
    }
    const controller = new AbortController();
    writing.current = controller;
    const revision = record.modified;
    const snapshot = { ...record.draft };
    setMode("saving");
    setMessage("");
    try {
      const response = await fetch("/api/career-profile", {
        method: "PUT", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedUserId: record.userId, version: record.version, draft: snapshot }),
      });
      if (controller.signal.aborted || active.current !== record || record.deleting) return;
      if (response.status === 409 || await isSignInRequired(response)) {
        if (!controller.signal.aborted && active.current === record) {
          failed.current = true;
          setMode("error");
          setMessage("Profile changed in another session. Reload the page to review it before saving.");
        }
        return;
      }
      if (!response.ok) throw new Error("Profile save failed");
      const saved: Snapshot = await response.json();
      if (controller.signal.aborted || active.current !== record || record.deleting) return;
      if (saved.userId !== record.userId || typeof saved.version !== "string") throw new Error("Invalid save response");
      record.version = saved.version;
      record.persisted = revision;
      if (record.modified === revision) {
        setMode("saved");
      }
    } catch {
      if (!controller.signal.aborted && active.current === record && !record.deleting) {
        failed.current = true;
        setMode("error");
        setMessage("Could not save your profile. Retry saving.");
      }
    } finally {
      if (writing.current === controller) writing.current = null;
      if (!controller.signal.aborted && active.current === record && !record.deleting &&
        record.modified !== record.persisted && !failed.current) {
        // A later edit arrived during the write. Save it with the new server version.
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void flush.current(), 1_000);
      }
    }
  }, []);

  useEffect(() => {
    flush.current = save;
  }, [save]);

  const change = useCallback((next: ProfileDraft) => {
    const record = active.current;
    if (record) {
      if (record.deleting || paused.current || mode === "error" && (message.includes("another session") || message.includes("changed elsewhere") || message.includes("confirm your account"))) return;
      record.draft = next;
      record.modified++;
      failed.current = false;
      setDraft(next);
      setMode("ready");
      setMessage("");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush.current(), 1_000);
    } else if (mode === "temporary") {
      setDraft(next);
    }
  }, [mode, message]);

  const retry = useCallback(() => {
    if (active.current) {
      if (message.includes("another session") || message.includes("changed elsewhere") ||
        message.includes("delete")) {
        cancel();
        void reload();
      } else if (message.includes("confirm your account")) {
        // Revalidate the session without discarding unsaved local edits.
        void reload();
      } else void flush.current();
    } else void reload();
  }, [reload, message, cancel]);

  const remove = useCallback(async () => {
    const record = active.current;
    if (!record || record.deleting || writing.current || paused.current ||
      message.includes("another session") || message.includes("changed elsewhere") ||
      message.includes("confirm your account")) return;
    if (!window.confirm("Delete your permanent career profile? This cannot be undone.")) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    // Avoid overlapping writes; the DELETE version precondition also rejects stale clients.
    record.deleting = true;
    setMode("deleting");
    setMessage("");
    const controller = new AbortController();
    writing.current = controller;
    try {
      const response = await fetch("/api/career-profile", {
        method: "DELETE", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedUserId: record.userId, version: record.version }),
      });
      if (controller.signal.aborted || active.current !== record) return;
      if (response.status === 409 || await isSignInRequired(response)) {
        setMode("error");
        setMessage("Your profile changed elsewhere. Reload the page before deleting.");
        return;
      }
      if (!response.ok) throw new Error("Profile delete failed");
      const deleted: Snapshot = await response.json();
      if (controller.signal.aborted || active.current !== record || deleted.userId !== record.userId || typeof deleted.version !== "string") return;
      record.version = deleted.version;
      record.draft = emptyCareerDraft;
      record.modified = 0;
      record.persisted = 0;
      setDraft(emptyCareerDraft);
      setMode("ready");
      setMessage("Permanent profile deleted.");
    } catch {
      if (!controller.signal.aborted && active.current === record) {
        setMode("error");
        setMessage("Could not delete the profile. Retry after refreshing.");
      }
    } finally {
      if (active.current === record) record.deleting = false;
      if (writing.current === controller) writing.current = null;
    }
  }, [message]);

  useEffect(() => {
    mounted.current = true;
    const stop = watchSession(() => void reload());
    queueMicrotask(() => { if (mounted.current) void reload(); });
    return () => {
      mounted.current = false;
      stop();
      cancel();
    };
  }, [cancel, reload]);

  return { draft, change, mode, message, retry, remove, permanent };
}
