"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import Parse from "@/lib/parse-client";

type AddGuestResult = { success?: boolean; name?: string; alreadyGoing?: boolean; smsSent?: boolean };

/**
 * "Add a guest" on the host's plan screen: someone who said yes in person and
 * won't RSVP themselves. A name and a mobile number; the server
 * (addGuestToPlan) gives them a confirmed seat and texts them who added them.
 * Stays open after a save so a host can add several people in a row.
 */
export default function AddGuestForm({
  eventGroupId,
  onAdded,
  onClose,
}: {
  eventGroupId: string;
  /** A guest was added (or was already going): reload the list and the counts. */
  onAdded: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const digits = phone.replace(/\D/g, "");
  const ready = name.trim().length > 0 && digits.length >= 10 && !saving;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setSaving(true);
    setError(null);
    setDone(null);
    try {
      const res = (await Parse.Cloud.run("addGuestToPlan", {
        eventGroupId,
        name: name.trim(),
        phoneNumber: phone,
      })) as AddGuestResult;
      const who = res.name || name.trim();
      setDone(
        res.alreadyGoing
          ? `${who} is already on the list.`
          : res.smsSent
            ? `${who} is on the list. We texted them a confirmation.`
            : `${who} is on the list, but the confirmation text didn't send. Let them know yourself.`
      );
      setName("");
      setPhone("");
      onAdded();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Couldn't add the guest. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    "w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900";

  return (
    <form onSubmit={submit} className="border-t border-zinc-100 px-3.5 py-3 space-y-2.5">
      <p className="text-xs text-zinc-500">
        For someone who told you they&apos;re coming. They get a confirmed spot and one text saying you added them.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label htmlFor="add-guest-name" className="sr-only">Guest&apos;s name</label>
          <input
            id="add-guest-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            autoComplete="off"
            placeholder="Rosa Martinez"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="add-guest-phone" className="sr-only">Guest&apos;s mobile number</label>
          <input
            id="add-guest-phone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            type="tel"
            inputMode="tel"
            autoComplete="off"
            placeholder="(718) 555-0142"
            className={inputClass}
          />
        </div>
      </div>
      {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
      {done && <p className="text-xs text-emerald-700" role="status">{done}</p>}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="h-8 px-3 rounded-lg text-[13px] font-medium text-zinc-600 hover:bg-zinc-100"
        >
          {done ? "Done" : "Cancel"}
        </button>
        <button
          type="submit"
          disabled={!ready}
          className="h-8 px-3 rounded-lg bg-zinc-900 text-white text-[13px] font-medium inline-flex items-center gap-1.5 hover:bg-zinc-800 disabled:opacity-50"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Add and text them
        </button>
      </div>
    </form>
  );
}
